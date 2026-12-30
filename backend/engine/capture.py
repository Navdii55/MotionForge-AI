import math
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from threading import Condition, Thread
from time import monotonic_ns, perf_counter, sleep

import cv2
import numpy as np
from numpy.typing import NDArray

CAMERA_BACKENDS = {"auto": cv2.CAP_ANY, "dshow": cv2.CAP_DSHOW, "msmf": cv2.CAP_MSMF}
MAX_WAITING_FRAME_AGE = .25


class CameraError(RuntimeError):
    pass


class CameraShutdownError(CameraError):
    pass


@dataclass(frozen=True, slots=True)
class CaptureFrame:
    seq: int
    t_ms: int
    bgr: NDArray[np.uint8]
    captured_at: float | None = None
    acquisition_ms: float | None = None


class LatestFrames(Iterator[CaptureFrame]):
    """A one-frame handoff from the camera reader to the inference loop."""

    def __init__(self):
        self._ready = Condition()
        self._frame: CaptureFrame | None = None
        self._closed = False
        self._error: Exception | None = None
        self._expired = 0

    def offer(self, frame: CaptureFrame) -> bool:
        with self._ready:
            if self._closed:
                return False
            self._frame = frame
            self._ready.notify()
            return True

    def close(self, error: Exception | None = None, *, discard: bool = False) -> None:
        with self._ready:
            self._closed = True
            self._error = error
            if discard:
                self._frame = None
            self._ready.notify_all()

    def __next__(self) -> CaptureFrame:
        deadline = perf_counter() + 5
        with self._ready:
            while self._ready.wait_for(lambda: self._frame is not None or self._closed, deadline - perf_counter()):
                frame, self._frame = self._frame, None
                if frame is not None:
                    if frame.captured_at is None or perf_counter() - frame.captured_at <= MAX_WAITING_FRAME_AGE:
                        return frame
                    self._expired += 1
                if self._closed:
                    if self._error is not None:
                        raise self._error
                    raise StopIteration
                if perf_counter() >= deadline:
                    break
            raise CameraError("Timed out waiting for the camera to deliver a fresh frame.")

    def queue_metrics(self) -> tuple[int, int]:
        with self._ready:
            return int(self._frame is not None), self._expired


def validate_frame(frame: object) -> None:
    if (
        not isinstance(frame, np.ndarray)
        or frame.dtype != np.uint8
        or frame.ndim != 3
        or frame.shape[2] != 3
        or frame.size == 0
    ):
        raise ValueError("Expected a non-empty 8-bit BGR frame.")


def _read_frames(camera: cv2.VideoCapture, live: bool) -> Iterator[CaptureFrame]:
    fps = camera.get(cv2.CAP_PROP_FPS) if not live else 0
    interval = 1000 / fps if math.isfinite(fps) and fps > 0 else None
    first_ms = None
    previous_ms = -1
    seq = 0
    missed_reads = 0
    while True:
        read_start = perf_counter()
        ok, frame = camera.read()
        delivered = perf_counter()
        if not ok:
            if live:
                missed_reads += 1
                if missed_reads < 3:
                    sleep(0.03)
                    continue
                raise CameraError("Camera stopped returning frames. Check access or reconnect it.")
            if seq == 0:
                raise RuntimeError("The video contains no decodable frames.")
            # shortcut: OpenCV reports EOF and late decode failures alike, use a decoder with explicit errors if needed.
            return
        missed_reads = 0
        validate_frame(frame)
        position = monotonic_ns() // 1_000_000 if live else camera.get(cv2.CAP_PROP_POS_MSEC)
        if math.isfinite(position) and position >= 0 and first_ms is None:
            first_ms = position
        timestamp = round(position - first_ms) if first_ms is not None and math.isfinite(position) else -1
        if timestamp <= previous_ms:
            if live or seq == 0:
                timestamp = previous_ms + 1
            elif interval is not None:
                timestamp = previous_ms + max(1, round(seq * interval) - round((seq - 1) * interval))
            else:
                raise RuntimeError("Video has neither usable frame timestamps nor a usable FPS.")
        yield CaptureFrame(seq, timestamp, frame, delivered if live else None, (delivered - read_start) * 1000)
        previous_ms = timestamp
        seq += 1


@contextmanager
def open_capture(source: int | Path, width: int, height: int, *, backend: int = cv2.CAP_ANY,
                 target_fps: int | None = None) -> Iterator[Iterator[CaptureFrame]]:
    live = isinstance(source, int)
    if not live and not source.is_file():
        raise FileNotFoundError(f"Video file not found: {source}")
    camera = cv2.VideoCapture(source, backend) if live and backend != cv2.CAP_ANY else cv2.VideoCapture(source if live else str(source))
    try:
        if not camera.isOpened():
            if live:
                raise CameraError(f"Cannot open camera {source}. Check Windows camera permissions and close other camera apps.")
            raise RuntimeError(f"Cannot open video: {source}. Check the file and codec.")
        if live:
            camera.set(cv2.CAP_PROP_FRAME_WIDTH, width)
            camera.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
            if target_fps is not None:
                camera.set(cv2.CAP_PROP_FPS, target_fps)
        yield _read_frames(camera, live)
    finally:
        camera.release()


@contextmanager
def open_latest_camera(index: int, width: int, height: int, *, backend: int = cv2.CAP_ANY,
                       target_fps: int | None = None,
                       on_frame: Callable[[CaptureFrame], None] | None = None) -> Iterator[LatestFrames]:
    latest = LatestFrames()

    def read_camera() -> None:
        try:
            with open_capture(index, width, height, backend=backend, target_fps=target_fps) as frames:
                for frame in frames:
                    if not latest.offer(frame):
                        break
                    if on_frame is not None:
                        on_frame(frame)
        except Exception as exc:
            latest.close(exc)
        else:
            latest.close()

    reader = Thread(target=read_camera, name="motionforge-camera", daemon=True)
    reader.start()
    try:
        yield latest
    finally:
        latest.close()
        reader.join(timeout=5)
        if reader.is_alive():
            raise CameraShutdownError("Camera driver did not release within five seconds. Restart the process before opening the camera again.")
