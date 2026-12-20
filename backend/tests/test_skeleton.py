from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import Mock

import numpy as np
import pytest

from backend.engine import capture, cli
from backend.engine.calibration import calibrate
from backend.engine.capture import CaptureFrame
from backend.engine.geometry import add, cross, dot, geometric_angle, scaled
from backend.engine.overlay import Overlay
from backend.engine.pose import HandLandmark, HandPose, Landmark, PoseFrame, PoseMetrics
from backend.engine.skeleton import BODY_PARENTS, body_landmarks_v1, canonical_delta, reconstruct
from backend.engine.viewer import SkeletonViewer


RAW_HIPS = (1.25, -.3, 2.5)
NEUTRAL = {
    0: (0., .69, .10), 7: (.08, .7, 0.), 8: (-.08, .7, 0.),
    11: (.21, .5, 0.), 12: (-.21, .5, 0.), 13: (.22, .25, 0.), 14: (-.22, .25, 0.),
    15: (.23, 0., 0.), 16: (-.23, 0., 0.), 23: (.12, 0., 0.), 24: (-.12, 0., 0.),
    25: (.12, -.38, 0.), 26: (-.12, -.38, 0.), 27: (.12, -.77, 0.), 28: (-.12, -.77, 0.),
    29: (.12, -.82, -.07), 30: (-.12, -.82, -.07), 31: (.12, -.82, .12), 32: (-.12, -.82, .12),
}


def raw(point, offset=RAW_HIPS):
    return add(offset, (point[0], -point[1], -point[2]))


def body(points=NEUTRAL):
    return tuple(Landmark(id_, (.5, .5, 0.), raw(p), .94, .91) for id_, p in reversed(tuple(points.items())))


def hand(side, seq=4, t_ms=120):
    fingers = {0: (0., 0., 0.), 4: (.05, .06, .01), 5: (.02, .04, 0.), 6: (.02, .08, 0.),
               7: (.06, .08, 0.), 8: (.08, .08, 0.), 9: (0., .05, 0.),
               17: (-.03, .04, 0.), 20: (-.05, .09, 0.)}
    origin = (.7, -.42, .15)
    return HandPose(tuple(HandLandmark(id_, (.3, .4, 0.), raw(p, origin)) for id_, p in reversed(tuple(fingers.items()))),
                    side, .94, seq, t_ms)


def pose(landmarks=None, left=None, right=None, tracking="tracked"):
    return PoseFrame(4, 120, "video", tracking, body() if landmarks is None else landmarks, PoseMetrics(10., 30.),
                     left_hand=left, right_hand=right)


def test_right_handed_camera_axes_and_metric_scale():
    x = canonical_delta((2., 0., 0.), (0., 0., 0.))
    y = canonical_delta((0., 3., 0.), (0., 0., 0.))
    z = canonical_delta((0., 0., 4.), (0., 0., 0.))
    assert (x, y, z) == ((2., 0., 0.), (0., -3., 0.), (0., 0., -4.))
    assert dot(cross(x, y), z) == 24


def test_reordered_body_normalization_lengths_directions_and_frames():
    frame = reconstruct(pose())
    joints = {joint.id: joint for joint in frame.body}
    assert set(joints) == set(BODY_PARENTS) == set(range(33))
    assert frame.raw_hip_center == pytest.approx(RAW_HIPS)
    assert frame.hip_center == pytest.approx((0., 0., 0.))
    assert frame.shoulder_center == pytest.approx((0., .5, 0.))
    assert joints[23].position == pytest.approx(NEUTRAL[23])
    assert joints[23].raw_world == pytest.approx(raw(NEUTRAL[23]))
    bone = next(b for b in frame.bones if (b.parent, b.child) == (23, 25))
    assert bone.length_m == pytest.approx(.38)
    assert bone.direction == pytest.approx((0., -1., 0.))
    assert frame.angles["left_knee"].degrees == pytest.approx(180)
    assert set(frame.orientations) == {"torso", "head", "left_foot", "right_foot", "left_ankle", "right_ankle"}
    for orientation in frame.orientations.values():
        assert cross(orientation.x, orientation.y) == pytest.approx(orientation.z)
    assert (frame.seq, frame.t_ms, frame.inference.inference_ms) == (4, 120, 10.)
    packet = {joint["id"]: joint for joint in body_landmarks_v1(frame)}
    assert packet[23]["world"] == pytest.approx(NEUTRAL[23]) and packet[23]["confidence"] == .91
    assert 1 not in packet


def test_missing_duplicate_unreliable_invalid_and_degenerate_geometry():
    data = [joint for joint in body() if joint.id not in (8, 26)]
    data = [replace(joint, visibility=.2) if joint.id == 15 else joint for joint in data]
    data.append(Landmark(26, None, (float("nan"), 0., 0.), .98, .98))
    data.append(next(joint for joint in data if joint.id == 16))
    frame = reconstruct(pose(tuple(data)))
    joints = {joint.id: joint for joint in frame.body}
    assert all(not joints[id_].valid for id_ in (8, 15, 16, 26))
    assert joints[15].raw_world is not None and joints[26].raw_world is None
    assert "right_knee" not in frame.angles and "head" not in frame.orientations
    assert geometric_angle((0., 0., 0.), (0., 0., 0.), (1., 0., 0.)) is None
    assert geometric_angle((1., 0., 0.), (0., 0., 0.), (1., 0., 0.)) == 0
    missing_hip = reconstruct(pose(tuple(joint for joint in data if joint.id != 23)))
    assert missing_hip.tracking == "low_confidence" and not missing_hip.bones
    assert all(not j.valid for j in missing_hip.body)
    assert reconstruct(pose(tracking="no_person")).body == ()


def test_hands_preserve_namespaces_align_to_anatomical_wrists_and_measure_angles():
    result = reconstruct(pose(left=hand("right"), right=hand("left")))
    for h, side, wrist_id in ((result.left_hand, "left", 15), (result.right_hand, "right", 16)):
        assert h.side == side and h.model_handedness != side
        assert h.aligned and h.wrist_id == wrist_id and len(h.joints) == 21
        joints = {joint.id: joint for joint in h.joints}
        assert joints[0].position == pytest.approx(NEUTRAL[wrist_id])
        assert joints[8].wrist_relative == pytest.approx((.08, .08, 0.))
        assert joints[8].position == pytest.approx(add(NEUTRAL[wrist_id], (.08, .08, 0.)))
        assert joints[0].raw_world != joints[0].position
        assert joints[8].confidence is None and not joints[10].valid
        assert h.angles["index_pip"].degrees == pytest.approx(90)
        assert h.palm is not None and h.scale_method == "native"


def test_hand_scale_uses_only_consistent_shared_spans():
    h = hand("left")
    points = dict(NEUTRAL)
    hand_by_id = {joint.id: joint for joint in h.landmarks}
    for body_id, hand_id in ((21, 4), (19, 8), (17, 20)):
        offset = canonical_delta(hand_by_id[hand_id].world, hand_by_id[0].world)
        points[body_id] = add(points[15], scaled(offset, 1.1))
    result = reconstruct(pose(body(points), left=h))
    assert result.left_hand.scale_method == "matched_spans"
    assert result.left_hand.scale == pytest.approx(1.1)
    points[17] = (.8, .9, .8)
    assert reconstruct(pose(body(points), left=h)).left_hand.scale == 1


def test_stale_hands_and_missing_wrist_are_not_attached():
    result = reconstruct(pose(left=hand("left", seq=3), right=hand("right", t_ms=119)))
    assert result.left_hand is result.right_hand is None
    missing = tuple(j for j in body() if j.id != 15)
    result = reconstruct(pose(missing, left=hand("left")))
    assert not result.left_hand.aligned and not result.left_hand.bones
    assert result.left_hand.joints[8].wrist_relative is not None
    assert all(not joint.valid for joint in result.left_hand.joints)
    assert not reconstruct(pose(left=hand("left"), tracking="no_person")).left_hand.aligned


def test_neutral_calibration_measures_without_changing_scale_and_rejects_bad_posture():
    frame = reconstruct(pose(left=hand("left")))
    calibration = calibrate(frame)
    assert calibration.shoulder_width_m == pytest.approx(.42)
    assert calibration.leg_lengths_m == pytest.approx((.77, .77))
    assert calibration.torso_length_m == pytest.approx(.5)
    assert calibration.left_hand.palm_width_m > 0 and calibration.right_hand is None
    assert calibrate(reconstruct(pose())).torso_reference == calibration.torso_reference
    with pytest.raises(ValueError):
        calibrate(reconstruct(pose(tuple(j for j in body() if j.id != 28))))
    raised = {**NEUTRAL, 13: (.44, .5, 0.), 15: (.66, .5, 0.)}
    with pytest.raises(ValueError, match="close to your sides"):
        calibrate(reconstruct(pose(body(raised))))


def test_viewer_removes_lost_joint_hits_and_keeps_raster_bounded():
    viewer = SkeletonViewer()
    style = Overlay()
    image = np.zeros((240, 320, 3), dtype=np.uint8)
    assert viewer.render(image, reconstruct(pose(left=hand("left"))), style, 800, 360).shape == (360, 800, 3)
    assert viewer._hits
    viewer.render(image, reconstruct(pose(tracking="no_person")), style, 800, 360)
    assert not viewer._hits


def test_diagnostic_rejects_mismatched_frames_and_closes_tracking(monkeypatch):
    closed = []

    def mismatched(*_args, **_kwargs):
        try:
            yield CaptureFrame(3, 120, np.zeros((4, 4, 3), np.uint8)), pose()
        finally:
            closed.append(True)

    monkeypatch.setattr(cli, "track_frames", mismatched)
    args = SimpleNamespace(video=None, warmup_frames=0, hand_every=1, viewer=None, reconstruct=True, calibrate=False,
                           body_size=None, hand_size=None, adaptive=False, detection_confidence=.5,
                           presence_confidence=.5, tracking_confidence=.5, landmark_confidence=.5)
    with pytest.raises(RuntimeError, match="mismatched"):
        cli._run_session(args, iter(()), None, "performance", Overlay(), False, None)
    assert closed == [True]


def test_explicit_windows_backend_still_releases_capture(monkeypatch):
    camera = Mock()
    camera.isOpened.return_value = True
    factory = Mock(return_value=camera)
    monkeypatch.setattr(capture.cv2, "VideoCapture", factory)
    with capture.open_capture(0, 640, 480, backend=capture.cv2.CAP_DSHOW):
        pass
    factory.assert_called_once_with(0, capture.cv2.CAP_DSHOW)
    camera.release.assert_called_once_with()
