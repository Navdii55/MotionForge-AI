from contextlib import closing, contextmanager
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock

import cv2
import mediapipe as mp
import numpy as np
import pytest

from backend.engine import capture, cli
from backend.engine.capture import CaptureFrame, LatestFrames
from backend.engine.hands import HandAssociator, map_hands
from backend.engine.overlay import display_point, fit_viewport
from backend.engine.pose import HandLandmark, HandPose, Landmark
from backend.engine.presets import PRESETS
from backend.engine.tracking import _adjust_body_size, _adjust_hand_every, inference_image, track_frames


def hand_result(*hands):
    return SimpleNamespace(
        hand_landmarks=[[SimpleNamespace(x=x, y=i / 40, z=-0.1) for i in range(21)] for x, _ in hands],
        hand_world_landmarks=[[SimpleNamespace(x=-0.1, y=0.02, z=i / 100) for i in range(21)] for _ in hands],
        handedness=[[SimpleNamespace(category_name=label, score=0.9)] for _, label in hands],
    )


def pose_result():
    image = [SimpleNamespace(x=0.3, y=0.4, z=0.0, visibility=0.9, presence=0.9) for _ in range(33)]
    return SimpleNamespace(pose_landmarks=[image], pose_world_landmarks=[image])


def test_hand_mapping_keeps_native_confidence_and_omits_invalid_coordinates():
    result = hand_result((0.3, "Left"), (0.7, "Right"))
    result.hand_landmarks[1][20].x = float("inf")
    left, right = map_hands(result)
    assert (left.handedness, right.handedness, right.handedness_score) == ("left", "right", 0.9)
    assert [point.id for point in left.landmarks] == list(range(21))
    assert left.landmarks[20].world == (-0.1, 0.02, 0.20)
    assert not hasattr(left.landmarks[0], "visibility")
    assert right.landmarks[20].image is None
    assert map_hands(hand_result()) == ()


def test_association_prioritizes_anatomical_wrists_with_crossed_arms():
    # Anatomical left is on image right. Deliberately contradict the classifier.
    a, b = map_hands(hand_result((0.8, "Right"), (0.2, "Left")))
    body = [Landmark(i, None, None, None, None) for i in range(33)]
    body[15] = Landmark(15, (0.79, 0, 0), None, 0.9, 0.9)
    body[16] = Landmark(16, (0.21, 0, 0), None, 0.9, 0.9)
    associator = HandAssociator()
    assert associator.assign((a, b), tuple(body), 0, 0.75, 0.5) == (a, b)
    assert associator.assign((), tuple(body), 30, 0.75, 0.5) == (None, None)
    # A brief occlusion can still use the recent anatomical association.
    assert associator.assign((a, b), (), 60, 0.75, 0.5) == (a, b)
    # After expiry use the current classifier when anatomical wrists are unavailable.
    assert associator.assign((a, b), (), 300, 0.75, 0.5) == (b, a)


def test_body_overlay_rejects_missing_or_low_confidence_points():
    assert not Landmark(15, None, None, 0.9, 0.9).reliable(0.5)
    assert not Landmark(15, (0.1, 0.2, 0.3), None, 0.9, 0.3).reliable(0.5)


def test_display_mirrors_pixels_only_and_preserves_aspect_ratio():
    hand = HandPose((HandLandmark(0, (0.2, 0.3, -0.1), None),), "left", 0.8)
    point = hand.landmarks[0].image
    assert display_point(point, 101, 101, False) == (20, 30)
    assert display_point(point, 101, 101, True) == (80, 30)
    assert hand.handedness == "left" and hand.landmarks[0].image == (0.2, 0.3, -0.1)
    image = np.full((480, 640, 3), 200, np.uint8)
    assert fit_viewport(image, 640, 480) is image
    wider = fit_viewport(image, 800, 480)
    assert np.all(wider[:, :80] == 22) and np.all(wider[:, 80:720] == 200)


def test_inference_resize_keeps_normalized_positions_aligned():
    image = np.zeros((480, 640, 3), np.uint8)
    image[120:360, 160:480] = (10, 20, 30)
    resized = inference_image(CaptureFrame(0, 0, image), 320).numpy_view().copy()
    assert resized.shape == (240, 320, 3)
    original_point = display_point((0.5, 0.5, 0), 640, 480, False)
    model_point = display_point((0.5, 0.5, 0), 320, 240, False)
    assert original_point == tuple(value * 2 for value in model_point)
    assert tuple(resized[model_point[1], model_point[0]]) == (30, 20, 10)


def test_frame_handoff_keeps_only_newest_capture():
    latest = LatestFrames()
    image = np.zeros((4, 4, 3), np.uint8)
    for seq in range(200):
        assert latest.offer(CaptureFrame(seq, seq, image))
    latest.close()
    assert not latest.offer(CaptureFrame(200, 200, image))
    assert next(latest).seq == 199
    assert list(latest) == []


def test_latest_camera_releases_after_consumer_error(monkeypatch):
    camera = Mock()
    camera.isOpened.return_value = True
    camera.read.return_value = True, np.zeros((4, 4, 3), np.uint8)
    monkeypatch.setattr(cv2, "VideoCapture", Mock(return_value=camera))
    with pytest.raises(ValueError, match="consumer"):
        with capture.open_latest_camera(0, 640, 480) as frames:
            assert next(frames).bgr.shape == (4, 4, 3)
            raise ValueError("consumer")
    camera.release.assert_called_once_with()


@pytest.fixture
def tasks(monkeypatch, tmp_path):
    model = tmp_path / "local.task"
    model.touch()
    pose, hand = MagicMock(), MagicMock()
    pose.__enter__.return_value = pose
    hand.__enter__.return_value = hand
    pose_factory = Mock(return_value=pose)
    monkeypatch.setattr(mp.tasks.vision.PoseLandmarker, "create_from_options", pose_factory)
    monkeypatch.setattr(mp.tasks.vision.HandLandmarker, "create_from_options", Mock(return_value=hand))
    return model, pose, hand, pose_factory


def test_synchronized_hand_sampling_and_separate_namespaces(tasks):
    path, body, hand, _ = tasks
    body.detect_for_video.return_value = pose_result()
    hand.detect_for_video.side_effect = [hand_result((0.3, "Left"), (0.7, "Right")), hand_result()]
    # The wrist is occluded so handedness assigns the visible hands without a body wrist anchor.
    body.detect_for_video.return_value.pose_landmarks[0][16] = SimpleNamespace(x=0.1, y=0.1, z=0, presence=0, visibility=0)
    body.detect_for_video.return_value.pose_landmarks[0][15] = SimpleNamespace(x=0.1, y=0.1, z=0, presence=0, visibility=0)
    frames = iter(CaptureFrame(i, i * 30, np.zeros((8, 8, 3), np.uint8)) for i in range(3))
    poses = [pose for _, pose in track_frames(frames, live=False, model=path, hand_model=path, hand_every=2)]
    first, skipped, empty = poses
    assert (len(first.landmarks), len(first.left_hand.landmarks), len(first.right_hand.landmarks)) == (33, 21, 21)
    assert first.landmarks[0].id == first.left_hand.landmarks[0].id == first.right_hand.landmarks[0].id == 0
    assert [call.args[1] for call in hand.detect_for_video.call_args_list] == [0, 60]
    assert skipped.left_hand is skipped.right_hand is skipped.metrics.hand_ms is None
    assert empty.left_hand is empty.right_hand is None and empty.metrics.hand_ms is not None
    body.__exit__.assert_called_once()
    hand.__exit__.assert_called_once()


def test_rejects_mismatched_live_result_and_closes_models(tasks):
    path, body, hand, factory = tasks
    body.detect_async.side_effect = lambda image, ms: factory.call_args.args[0].result_callback(pose_result(), image, ms - 1)
    latest = LatestFrames()
    latest.offer(CaptureFrame(0, 0, np.zeros((8, 8, 3), np.uint8)))
    with closing(track_frames(latest, live=True, model=path, hand_model=path)) as poses:
        with pytest.raises(RuntimeError, match="stale or mismatched"):
            next(poses)
    body.__exit__.assert_called_once()
    hand.__exit__.assert_called_once()
    hand.detect_for_video.assert_not_called()


def test_preset_configuration_and_adaptive_bounds():
    assert [(p.width, p.height, p.pose_model, p.hand_every) for p in PRESETS.values()] == [
        (640, 480, "lite", 3), (960, 540, "lite", 2), (1280, 720, "full", 1),
    ]
    assert PRESETS["quality"].hand_size > PRESETS["performance"].hand_size
    assert _adjust_hand_every(3, 3, 18, 24) == 4
    assert _adjust_hand_every(8, 3, 18, 24) == 8
    assert _adjust_hand_every(4, 3, 30, 24) == 3
    assert _adjust_hand_every(5, 3, 14, 24, maximum=3) == 3
    assert _adjust_hand_every(6, 6, 14, 24, maximum=3) == 6
    assert [_adjust_body_size(size, 640, 576, True) for size in (640, 608, 576)] == [608, 576, 576]
    assert _adjust_body_size(608, 640, 576, False) == 640


def test_capture_drops_expired_frames_and_propagates_disconnection():
    from time import perf_counter

    frames = LatestFrames()
    old = CaptureFrame(0, 0, np.zeros((8, 8, 3), np.uint8), perf_counter() - 1)
    frames.offer(old)
    assert frames.queue_metrics() == (1, 0)
    frames.close(capture.CameraError("Disconnected"))
    with pytest.raises(capture.CameraError, match="Disconnected"):
        next(frames)
    assert frames.queue_metrics() == (0, 1)


def test_reused_color_buffer_does_not_mutate_an_inflight_image():
    scratch = {}
    black = CaptureFrame(0, 0, np.zeros((8, 8, 3), np.uint8))
    white = CaptureFrame(1, 33, np.full_like(black.bgr, 255))
    first = inference_image(black, 4, scratch)
    original_buffer = scratch["rgb"]
    second = inference_image(white, 4, scratch)
    assert original_buffer is scratch["rgb"]
    assert first.numpy_view().max() == 0 and second.numpy_view().min() == 255


def test_reset_keeps_camera_and_preset_switch_closes_it_before_reopening(monkeypatch):
    windows = []

    @contextmanager
    def camera(index, width, height):
        windows.append(("open", index, width, height))
        try:
            yield iter(())
        finally:
            windows.append(("closed", index, width, height))

    monkeypatch.setattr(cli, "open_latest_camera", camera)
    monkeypatch.setattr(cli, "_pose_model", Mock(return_value=None))
    monkeypatch.setattr(cli, "_run_session", Mock(side_effect=[("r", 1), ("2", 1), ("q", 1)]))
    monkeypatch.setattr(cli.sys, "argv", ["cli", "--headless"])
    assert cli.main() == 0
    assert windows == [("open", 0, 640, 480), ("closed", 0, 640, 480),
                       ("open", 0, 960, 540), ("closed", 0, 960, 540)]
