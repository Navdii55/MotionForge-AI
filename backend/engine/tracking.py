from collections.abc import Iterator
from contextlib import ExitStack
from dataclasses import replace
from pathlib import Path
from queue import Empty, Full, Queue
from time import perf_counter

import cv2
import mediapipe as mp

from .capture import CaptureFrame, LatestFrames
from .hands import HandAssociator, map_hands
from .pose import PoseFrame, PoseMetrics, map_landmarks
from .presets import pose_model_path

DEFAULT_MODEL = pose_model_path("lite")
vision = mp.tasks.vision


def inference_image(frame: CaptureFrame, size: int | None, scratch: dict | None = None) -> mp.Image:
    if scratch is None:
        scratch = {}
    bgr = frame.bgr
    height, width = bgr.shape[:2]
    if size is not None and max(width, height) > size:
        scale = size / max(width, height)
        dimensions = max(1, round(width * scale)), max(1, round(height * scale))
        bgr = scratch["bgr"] = cv2.resize(bgr, dimensions, dst=scratch.get("bgr"), interpolation=cv2.INTER_AREA)
    # Resizing the entire image leaves normalized x/y in the original frame's coordinate space.
    rgb = scratch["rgb"] = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB, dst=scratch.get("rgb"))
    # MediaPipe Image owns a copy, including when the graph returns asynchronously.
    return mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)


def require_model(path: Path) -> None:
    if not path.is_file():
        raise FileNotFoundError(f"Model not found: {path}. See the README for official model downloads.")


def _cpu_model(path: Path) -> mp.tasks.BaseOptions:
    return mp.tasks.BaseOptions(model_asset_path=str(path), delegate=mp.tasks.BaseOptions.Delegate.CPU)


def _pose_results(frames, landmarker, completed, live, body_size):
    pending = None
    previous_seq = previous_ms = -1
    latest = isinstance(frames, LatestFrames)
    scratch = {}
    for frame in frames:
        if frame.seq <= previous_seq or frame.t_ms <= previous_ms:
            raise ValueError("Input frames must have increasing sequence numbers and timestamps.")
        previous_seq, previous_ms = frame.seq, frame.t_ms

        if pending is not None:
            try:
                result, timestamp, finished = completed.get_nowait()
            except Empty:
                if perf_counter() - pending[2] > 5:
                    raise RuntimeError("Timed out waiting for MediaPipe live inference.") from None
                continue
            result_frame, result_image, started = pending
            if timestamp != result_frame.t_ms:
                raise RuntimeError("Rejected a stale or mismatched MediaPipe callback.")

        image = inference_image(frame, body_size(), scratch)
        submitted = perf_counter()
        if not live:
            result = landmarker.detect_for_video(image, frame.t_ms)
            yield frame, image, result, (perf_counter() - submitted) * 1000
        elif latest:
            landmarker.detect_async(image, frame.t_ms)
            # The camera thread replaces its single waiting frame while inference runs.
            try:
                result, timestamp, finished = completed.get(timeout=5)
            except Empty:
                raise RuntimeError("Timed out waiting for MediaPipe live inference.") from None
            if timestamp != frame.t_ms:
                raise RuntimeError("Rejected a stale or mismatched MediaPipe callback.")
            yield frame, image, result, (finished - submitted) * 1000
        else:
            landmarker.detect_async(image, frame.t_ms)
            if pending is not None:
                yield result_frame, result_image, result, (finished - started) * 1000
            pending = frame, image, submitted


def _adjust_hand_every(current: int, minimum: int, fps: float, target: float, maximum: int = 8) -> int:
    limit = max(minimum, maximum)
    current = min(current, limit)
    if fps < target * 0.90:
        return min(current + 1, limit)
    if fps > target * 1.10:
        return max(current - 1, minimum)
    return current


def _adjust_body_size(current: int, original: int, floor: int, overloaded: bool) -> int:
    return max(floor, current - 32) if overloaded else min(original, current + 32)


def track_frames(
    frames: Iterator[CaptureFrame],
    *,
    live: bool,
    model: Path = DEFAULT_MODEL,
    detection_confidence: float = 0.5,
    presence_confidence: float = 0.5,
    tracking_confidence: float = 0.5,
    landmark_confidence: float = 0.5,
    hand_model: Path | None = None,
    hand_every: int = 1,
    body_size: int | None = None,
    hand_size: int | None = None,
    adaptive_target: float | None = None,
    adaptive_body_floor: int | None = None,
) -> Iterator[tuple[CaptureFrame, PoseFrame]]:
    require_model(model)
    if hand_model is not None:
        require_model(hand_model)

    completed: Queue[tuple[vision.PoseLandmarkerResult, int, float]] = Queue(maxsize=1)

    def on_result(result: vision.PoseLandmarkerResult, _image: mp.Image, timestamp: int) -> None:
        try:
            completed.put_nowait((result, timestamp, perf_counter()))
        except Full:
            return

    options = vision.PoseLandmarkerOptions(
        base_options=_cpu_model(model),
        running_mode=vision.RunningMode.LIVE_STREAM if live else vision.RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=detection_confidence,
        min_pose_presence_confidence=presence_confidence,
        min_tracking_confidence=tracking_confidence,
        result_callback=on_result if live else None,
    )
    association = HandAssociator()
    current_interval = hand_every
    next_hand = 1
    had_body = False
    current_body_size = body_size
    hand_scratch = {}
    busy_ms = 0.
    overload_windows = 0
    previous_seq = None
    skipped = 0

    with ExitStack() as models:
        pose_task = models.enter_context(vision.PoseLandmarker.create_from_options(options))
        hand_task = None
        if hand_model is not None:
            hand_task = models.enter_context(vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(
                base_options=_cpu_model(hand_model), running_mode=vision.RunningMode.VIDEO, num_hands=2,
                min_hand_detection_confidence=detection_confidence,
                min_hand_presence_confidence=presence_confidence,
                min_tracking_confidence=tracking_confidence,
            )))

        started = pacing_started = perf_counter()
        results = _pose_results(frames, pose_task, completed, live, lambda: current_body_size)
        for count, (frame, body_image, result, body_ms) in enumerate(results, 1):
            landmarks = map_landmarks(result)
            reliable_torso = sum(point.id in (11, 12, 23, 24) and point.reliable(landmark_confidence) for point in landmarks)
            tracking = "no_person" if not landmarks else "tracked" if reliable_torso >= 2 else "low_confidence"
            if had_body and not landmarks:
                association = HandAssociator()
                next_hand = count
            elif adaptive_body_floor is not None and not had_body and landmarks:
                next_hand = count
            had_body = bool(landmarks)

            left = right = hand_ms = None
            if hand_task is not None and count >= next_hand:
                height, width = frame.bgr.shape[:2]
                longest = max(width, height)
                same_size = min(hand_size or longest, longest) == max(body_image.width, body_image.height)
                hand_image = body_image if same_size else inference_image(frame, hand_size, hand_scratch)
                hand_start = perf_counter()
                hand_result = hand_task.detect_for_video(hand_image, frame.t_ms)
                hand_ms = (perf_counter() - hand_start) * 1000
                left, right = association.assign(map_hands(hand_result), landmarks, frame.t_ms, height / width, landmark_confidence)
                if left is not None:
                    left = replace(left, seq=frame.seq, t_ms=frame.t_ms)
                if right is not None:
                    right = replace(right, seq=frame.seq, t_ms=frame.t_ms)
                next_hand = count + current_interval

            finished = perf_counter()
            if adaptive_target is not None and adaptive_body_floor is not None and tracking != "tracked":
                current_body_size = body_size
                overload_windows = 0
            if adaptive_target is not None:
                busy_ms += body_ms + (hand_ms or 0)
                skipped += max(0, frame.seq - previous_seq - 1) if previous_seq is not None else 0
                previous_seq = frame.seq
            if adaptive_target is not None and count % 30 == 0:
                fps = 30 / max(finished - pacing_started, 1e-9)
                busy = busy_ms / max((finished - pacing_started) * 1000, 1e-9)
                if hand_task is not None:
                    if adaptive_body_floor is None:
                        current_interval = _adjust_hand_every(current_interval, hand_every, fps, adaptive_target)
                    else:
                        # Keep roughly four hand passes per second where the actual processed rate permits.
                        limit = min(5, int(fps / 4))
                        current_interval = (_adjust_hand_every(current_interval, hand_every, fps, adaptive_target, limit)
                                            if busy >= .65 else hand_every)
                if adaptive_body_floor is not None and current_body_size is not None and body_size is not None:
                    overloaded = fps < adaptive_target * .9 and busy >= .75 and skipped >= 3 and tracking == "tracked"
                    overload_windows = overload_windows + 1 if overloaded else 0
                    if overload_windows >= 2 or busy < .65 or tracking != "tracked":
                        current_body_size = _adjust_body_size(current_body_size, body_size, adaptive_body_floor, overloaded)
                        overload_windows = 0
                pacing_started = finished
                busy_ms, skipped = 0., 0

            processing_ms = None if frame.captured_at is None else (finished - frame.captured_at) * 1000
            yield frame, PoseFrame(
                seq=frame.seq, t_ms=frame.t_ms, source="webcam" if live else "video", tracking=tracking,
                landmarks=landmarks, left_hand=left, right_hand=right,
                metrics=PoseMetrics(body_ms, count / max(finished - started, 1e-9), hand_ms, processing_ms,
                                    current_interval if hand_task is not None else None,
                                    max(body_image.width, body_image.height)),
            )
