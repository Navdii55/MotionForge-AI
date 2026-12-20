from contextlib import closing
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock

import cv2
import mediapipe as mp
import numpy as np
import pytest

from backend.engine import capture
from backend.engine.capture import CaptureFrame, open_capture, validate_frame
from backend.engine.pose import map_landmarks
from backend.engine.tracking import track_frames


def body_result():
    return SimpleNamespace(
        pose_landmarks=[[SimpleNamespace(x=i / 33, y=0.2, z=-0.3, visibility=0.8, presence=0.9) for i in range(33)]],
        pose_world_landmarks=[[SimpleNamespace(x=i * 0.01, y=-0.5, z=0.1) for i in range(33)]],
    )


def test_landmark_mapping_preserves_ids_coordinates_and_confidence():
    result = body_result()
    landmarks = map_landmarks(result)
    assert tuple(point.id for point in landmarks) == tuple(range(33))
    assert landmarks[23].image == (23 / 33, 0.2, -0.3)
    assert landmarks[23].world == pytest.approx((0.23, -0.5, 0.1))
    assert (landmarks[23].visibility, landmarks[23].presence) == (0.8, 0.9)
    result.pose_world_landmarks[0][23].x = float("nan")
    assert map_landmarks(result)[23].world is None
    result.pose_landmarks[0].pop()
    with pytest.raises(RuntimeError, match="33"):
        map_landmarks(result)


@pytest.mark.parametrize("frame", [None, np.empty((0, 1, 3), np.uint8), np.zeros((2, 2)), np.zeros((2, 2, 4), np.uint8)])
def test_invalid_frames_are_rejected(frame):
    with pytest.raises(ValueError, match="BGR"):
        validate_frame(frame)


@pytest.fixture
def bgr():
    return np.full((2, 2, 3), [1, 2, 3], dtype=np.uint8)


@pytest.fixture
def camera(monkeypatch):
    camera = Mock()
    camera.isOpened.return_value = True
    monkeypatch.setattr(capture.cv2, "VideoCapture", Mock(return_value=camera))
    return camera


def test_webcam_timestamps_are_relative_and_strictly_increasing(monkeypatch, camera, bgr):
    times = iter([500_000_000, 500_000_050, 518_000_000])
    monkeypatch.setattr(capture, "monotonic_ns", lambda: next(times))
    camera.read.side_effect = [(False, None), (True, bgr), (False, None), (True, bgr), (True, bgr)]
    with open_capture(0, 1280, 720) as frames:
        captured = [next(frames) for _ in range(3)]
    assert [frame.seq for frame in captured] == [0, 1, 2]
    assert [frame.t_ms for frame in captured] == [0, 1, 18]
    camera.set.assert_any_call(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    camera.release.assert_called_once_with()


def test_video_uses_decoder_timestamps_with_fps_fallback(camera, bgr, tmp_path):
    video = tmp_path / "local.avi"
    video.touch()
    camera.read.side_effect = [(True, bgr)] * 4 + [(False, None)]
    camera.get.side_effect = [30, 100, 142, 142, 201]
    with open_capture(video, 1280, 720) as frames:
        assert [frame.t_ms for frame in frames] == [0, 42, 76, 101]
    camera.set.assert_not_called()
    camera.release.assert_called_once_with()


@pytest.mark.parametrize("opened, read, error", [(False, None, RuntimeError), (True, (False, None), RuntimeError), (True, (True, None), ValueError)])
def test_camera_is_released_after_failure(camera, opened, read, error):
    camera.isOpened.return_value = opened
    camera.read.return_value = read
    with pytest.raises(error):
        with open_capture(0, 640, 480) as frames:
            next(frames)
    camera.release.assert_called_once_with()


@pytest.fixture
def landmarker(monkeypatch, tmp_path):
    model = tmp_path / "mock.task"
    model.touch()
    task = MagicMock()
    task.__enter__.return_value = task
    factory = Mock(return_value=task)
    monkeypatch.setattr(mp.tasks.vision.PoseLandmarker, "create_from_options", factory)
    return model, task, factory


def test_tracking_loss_clears_landmarks_and_video_keeps_order(landmarker, bgr):
    model, task, factory = landmarker
    missing = SimpleNamespace(pose_landmarks=[], pose_world_landmarks=[])
    task.detect_for_video.side_effect = [body_result(), missing, body_result()]
    frames = iter(CaptureFrame(i, i * 33, bgr) for i in range(3))

    results = [pose for _, pose in track_frames(frames, live=False, model=model)]

    assert [pose.t_ms for pose in results] == [0, 33, 66]
    assert [pose.tracking for pose in results] == ["tracked", "no_person", "tracked"]
    assert [len(pose.landmarks) for pose in results] == [33, 0, 33]
    assert results[0].coordinate_system == "MEDIAPIPE_RAW"
    assert list(task.detect_for_video.call_args_list[0].args[0].numpy_view()[0, 0]) == [3, 2, 1]
    assert factory.call_args.args[0].running_mode == mp.tasks.vision.RunningMode.VIDEO
    task.__exit__.assert_called_once()


def test_live_inference_skips_superseded_frames_and_pairs_callback(landmarker, bgr):
    model, task, factory = landmarker

    def frames():
        yield CaptureFrame(0, 0, bgr)
        yield CaptureFrame(1, 10, bgr)
        options = factory.call_args.args[0]
        options.result_callback(body_result(), None, 0)
        yield CaptureFrame(2, 20, bgr)

    with closing(track_frames(frames(), live=True, model=model)) as results:
        frame, pose = next(results)
        assert (frame.seq, pose.seq, pose.t_ms) == (0, 0, 0)
        assert [call.args[1] for call in task.detect_async.call_args_list] == [0, 20]
        assert factory.call_args.args[0].running_mode == mp.tasks.vision.RunningMode.LIVE_STREAM
    task.__exit__.assert_called_once()
