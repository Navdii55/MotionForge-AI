from dataclasses import dataclass
from math import dist

from .geometry import Basis
from .pose import XYZ
from .skeleton import FINGERS, HAND_EDGES, LIMB_EDGES, HandSkeleton, SkeletonFrame


@dataclass(frozen=True, slots=True)
class HandProportions:
    palm_width_m: float
    palm_length_m: float
    finger_lengths_m: dict[str, float]
    segments_m: tuple[tuple[int, int, float], ...] = ()


@dataclass(frozen=True, slots=True)
class NeutralCalibration:
    seq: int
    t_ms: int
    shoulder_width_m: float
    hip_width_m: float
    torso_length_m: float
    arm_lengths_m: tuple[float, float]
    leg_lengths_m: tuple[float, float]
    torso_reference: Basis
    left_hand: HandProportions | None
    right_hand: HandProportions | None
    limb_segments_m: tuple[tuple[int, int, float], ...] = ()


def _chain_length(points: dict[int, XYZ], chain: tuple[int, ...]) -> float:
    lengths = [dist(points[a], points[b]) for a, b in zip(chain, chain[1:])]
    return sum(lengths) if min(lengths) > 1e-8 else 0


def _hand_proportions(hand: HandSkeleton | None) -> HandProportions | None:
    if hand is None or not hand.aligned or hand.palm is None:
        return None
    points = {point.id: point.position for point in hand.joints if point.position is not None}
    if not all(id_ in points for id_ in (0, 5, 9, 17)):
        return None
    width, length = dist(points[5], points[17]), dist(points[0], points[9])
    fingers = {}
    for name, chain in FINGERS.items():
        if all(id_ in points for id_ in chain[1:]) and (finger := _chain_length(points, chain[1:])) > 0:
            fingers[name] = finger
    segments = tuple((a, b, length) for a, b in HAND_EDGES if a != 0 and a in points and b in points
                     and (length := dist(points[a], points[b])) > 1e-8)
    return HandProportions(width, length, fingers, segments)


def calibrate(frame: SkeletonFrame) -> NeutralCalibration:
    """Measure one well-observed neutral standing frame without changing subsequent coordinates."""
    torso = frame.orientations.get("torso")
    joints = {joint.id: joint.position for joint in frame.body if joint.position is not None
              and joint.confidence is not None and joint.confidence >= .65}
    required = (11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28)
    if frame.tracking != "tracked" or torso is None or frame.hip_center is None or frame.shoulder_center is None:
        raise ValueError("Show both hips and shoulders in a standing pose.")
    if not all(id_ in joints for id_ in required):
        raise ValueError("Show both shoulders, elbows, wrists, hips, knees, and ankles clearly.")
    if torso.y[1] < .94 or abs(joints[27][1] - joints[28][1]) > .12:
        raise ValueError("Stand upright with both feet on the same level and the camera upright.")
    for side in ("left", "right"):
        for name in ("knee", "elbow", "hip"):
            angle = frame.angles.get(f"{side}_{name}")
            if angle is None or angle.degrees < 155:
                raise ValueError("Stand with straight legs and let your straight arms rest at your sides.")
        shoulder = frame.angles.get(f"{side}_shoulder")
        if shoulder is None or shoulder.degrees > 35:
            raise ValueError("Keep both arms close to your sides.")
    shoulder_width, hip_width = dist(joints[11], joints[12]), dist(joints[23], joints[24])
    torso_length = dist(frame.hip_center, frame.shoulder_center)
    arms = _chain_length(joints, (11, 13, 15)), _chain_length(joints, (12, 14, 16))
    legs = _chain_length(joints, (23, 25, 27)), _chain_length(joints, (24, 26, 28))
    if min(shoulder_width, hip_width, torso_length, *arms, *legs) <= 1e-8:
        raise ValueError("Calibration requires measurable limb and torso spans.")
    return NeutralCalibration(frame.seq, frame.t_ms, shoulder_width, hip_width, torso_length, arms, legs, torso,
                              _hand_proportions(frame.left_hand), _hand_proportions(frame.right_hand),
                              tuple((a, b, dist(joints[a], joints[b])) for a, b in LIMB_EDGES))
