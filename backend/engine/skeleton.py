from dataclasses import dataclass
from math import hypot
from statistics import median
from time import perf_counter
from typing import Literal, TypedDict

from .geometry import Basis, add, basis, cross, finite, geometric_angle, midpoint, scaled, sub, unit
from .pose import HandPose, Landmark, PoseFrame, PoseMetrics, Side, XYZ

type JointID = int | Literal["hips", "shoulders"]

# IDs are MediaPipe's anatomical IDs. The two virtual centers are outside the 33-joint namespace.
BODY_PARENTS: dict[int, JointID] = {
    0: "shoulders", 1: 0, 2: 1, 3: 2, 4: 0, 5: 4, 6: 5, 7: 3, 8: 6, 9: 0, 10: 0,
    11: "shoulders", 12: "shoulders", 13: 11, 14: 12, 15: 13, 16: 14,
    17: 15, 18: 16, 19: 15, 20: 16, 21: 15, 22: 16,
    23: "hips", 24: "hips", 25: 23, 26: 24, 27: 25, 28: 26, 29: 27, 30: 28, 31: 29, 32: 30,
}
BODY_EDGES = (("hips", "shoulders"), *((parent, joint) for joint, parent in BODY_PARENTS.items()))
LIMB_EDGES = ((11, 13), (13, 15), (12, 14), (14, 16), (23, 25), (25, 27), (24, 26), (26, 28))
FINGERS = {"thumb": (0, 1, 2, 3, 4), "index": (0, 5, 6, 7, 8), "middle": (0, 9, 10, 11, 12),
           "ring": (0, 13, 14, 15, 16), "little": (0, 17, 18, 19, 20)}
HAND_EDGES = tuple((a, b) for chain in FINGERS.values() for a, b in zip(chain, chain[1:]))
BODY_ANGLES = {
    "left_shoulder": (23, 11, 13), "right_shoulder": (24, 12, 14),
    "left_elbow": (11, 13, 15), "right_elbow": (12, 14, 16),
    "left_wrist": (13, 15, 19), "right_wrist": (14, 16, 20),
    "left_hip": (11, 23, 25), "right_hip": (12, 24, 26),
    "left_knee": (23, 25, 27), "right_knee": (24, 26, 28),
    "left_ankle": (25, 27, 31), "right_ankle": (26, 28, 32),
}
HAND_ANGLES = {
    f"{finger}_{name}": (chain[i - 1], chain[i], chain[i + 1])
    for finger, chain in FINGERS.items()
    for i, name in enumerate(("cmc", "mcp", "ip") if finger == "thumb" else ("mcp", "pip", "dip"), 1)
}


@dataclass(frozen=True, slots=True)
class Joint:
    id: int
    raw_image: XYZ | None
    raw_world: XYZ | None
    position: XYZ | None
    visibility: float | None = None
    presence: float | None = None
    wrist_relative: XYZ | None = None

    @property
    def confidence(self) -> float | None:
        return min(self.visibility, self.presence) if self.visibility is not None and self.presence is not None else None

    @property
    def valid(self) -> bool:
        return self.position is not None


@dataclass(frozen=True, slots=True)
class Bone:
    parent: JointID
    child: JointID
    direction: XYZ
    length_m: float


@dataclass(frozen=True, slots=True)
class JointAngle:
    joint: int
    degrees: float


@dataclass(frozen=True, slots=True)
class HandSkeleton:
    side: Side
    seq: int
    t_ms: int
    wrist_id: int
    joints: tuple[Joint, ...]
    bones: tuple[Bone, ...]
    angles: dict[str, JointAngle]
    palm: Basis | None
    scale: float
    scale_method: Literal["native", "matched_spans"]
    model_handedness: Side | None
    handedness_score: float | None

    @property
    def aligned(self) -> bool:
        return any(joint.id == 0 and joint.valid for joint in self.joints)


@dataclass(frozen=True, slots=True)
class SkeletonFrame:
    seq: int
    t_ms: int
    source: Literal["webcam", "video"]
    tracking: Literal["tracked", "low_confidence", "no_person"]
    body: tuple[Joint, ...]
    left_hand: HandSkeleton | None
    right_hand: HandSkeleton | None
    raw_hip_center: XYZ | None
    hip_center: XYZ | None
    shoulder_center: XYZ | None
    bones: tuple[Bone, ...]
    angles: dict[str, JointAngle]
    orientations: dict[str, Basis]
    inference: PoseMetrics
    reconstruction_ms: float
    coordinate_system: Literal["RH_Y_UP_HIP_RELATIVE"] = "RH_Y_UP_HIP_RELATIVE"


class BodyLandmarkV1(TypedDict):
    id: int
    image: XYZ | None
    world: XYZ | None
    confidence: float
    valid: bool


def body_landmarks_v1(frame: SkeletonFrame) -> tuple[BodyLandmarkV1, ...]:
    entries: list[BodyLandmarkV1] = []
    for joint in frame.body:
        if (confidence := joint.confidence) is not None:
            entries.append(BodyLandmarkV1(id=joint.id, image=joint.raw_image, world=joint.position,
                                         confidence=confidence, valid=joint.valid))
    return tuple(entries)


def canonical_delta(point: XYZ, origin: XYZ) -> XYZ | None:
    x, y, z = sub(point, origin)
    return finite((x, -y, -z))


def _by_id(points, count):
    result = {}
    duplicates = set()
    for point in points:
        if type(point.id) is int and 0 <= point.id < count:
            if point.id in result:
                duplicates.add(point.id)
            result[point.id] = point
    for id_ in duplicates:
        del result[id_]
    return result


def _score(value: float | None) -> float | None:
    return value if value is not None and 0 <= value <= 1 else None


def _reliable_world(point: Landmark | None, threshold: float) -> XYZ | None:
    if point is None or not all(v is not None and threshold <= v <= 1 for v in (point.visibility, point.presence)):
        return None
    return finite(point.world)


def _center(points, a, b) -> XYZ | None:
    first, second = points.get(a), points.get(b)
    return midpoint(first, second) if first is not None and second is not None else None


def _bones(points, edges) -> tuple[Bone, ...]:
    result = []
    for parent, child in edges:
        a, b = points.get(parent), points.get(child)
        if a is not None and b is not None:
            direction = sub(b, a)
            if (normalized := unit(direction)) is not None:
                result.append(Bone(parent, child, normalized, hypot(*direction)))
    return tuple(result)


def _angles(points, triples) -> dict[str, JointAngle]:
    result = {}
    for name, (a, joint, b) in triples.items():
        if (angle := geometric_angle(points.get(a), points.get(joint), points.get(b))) is not None:
            result[name] = JointAngle(joint, angle)
    return result


def _orientations(points, hips: XYZ | None, shoulders: XYZ | None) -> dict[str, Basis]:
    result = {}
    if hips is not None and shoulders is not None:
        if (torso := basis(sub(points[12], points[11]), sub(shoulders, hips), .04)) is not None:
            result["torso"] = torso
    ears = _center(points, 7, 8)
    if ears is not None and (nose := points.get(0)) is not None:
        right, front = sub(points[8], points[7]), sub(nose, ears)
        if hypot(*front) >= .02 and (head := basis(right, cross(right, front), .001)) is not None:
            result["head"] = head
    for side, knee, ankle, heel, toe in (("left", 25, 27, 29, 31), ("right", 26, 28, 30, 32)):
        a, h, t = points.get(ankle), points.get(heel), points.get(toe)
        if a is None or h is None or t is None:
            continue
        front, up = sub(t, h), sub(a, h)
        if hypot(*front) >= .025 and (foot := basis(cross(front, up), up, .001)) is not None:
            result[f"{side}_foot"] = foot
            if (k := points.get(knee)) is not None:
                shin = sub(k, a)
                if (ankle_basis := basis(cross(front, shin), shin, .001)) is not None:
                    result[f"{side}_ankle"] = ankle_basis
    return result


def body_geometry(points: dict[int, XYZ | None]):
    hips, shoulders = _center(points, 23, 24), _center(points, 11, 12)
    return (hips, shoulders, _bones({**points, "hips": hips, "shoulders": shoulders}, BODY_EDGES),
            _angles(points, BODY_ANGLES), _orientations(points, hips, shoulders))


def hand_geometry(local: dict[int, XYZ | None], unified: dict[int, XYZ | None]):
    index, middle, little = local.get(5), local.get(9), local.get(17)
    palm = basis(sub(index, little), middle, .018) if index is not None and middle is not None and little is not None else None
    return _bones(unified, HAND_EDGES), _angles(local, HAND_ANGLES), palm


def _hand(raw: HandPose | None, side: Side, frame: PoseFrame, body) -> HandSkeleton | None:
    if raw is None or raw.seq != frame.seq or raw.t_ms != frame.t_ms:
        return None
    positions = _by_id(raw.landmarks, 21)
    world = {id_: finite(point.world) for id_, point in positions.items()}
    origin = world.get(0)
    local = {id_: canonical_delta(point, origin) if origin is not None and point is not None else None
             for id_, point in world.items()}
    wrist_id, tip_ids = (15, (21, 19, 17)) if side == "left" else (16, (22, 20, 18))
    wrist = body.get(wrist_id)
    ratios = []
    if wrist is not None:
        for pf, hf in zip(tip_ids, (4, 8, 20), strict=True):
            tip, offset = body.get(pf), local.get(hf)
            if tip is not None and offset is not None and (length := hypot(*offset)) >= .025:
                ratios.append(hypot(*sub(tip, wrist)) / length)
    scale, scale_method = 1.0, "native"
    if len(ratios) == 3 and all(.7 <= ratio <= 1.4 for ratio in ratios):
        candidate = median(ratios)
        if max(ratios) - min(ratios) <= candidate * .15:
            scale, scale_method = candidate, "matched_spans"
    unified = {id_: finite(add(wrist, scaled(offset, scale))) if wrist is not None and offset is not None else None
               for id_, offset in local.items()}
    joints = tuple(Joint(id_, finite(positions[id_].image) if id_ in positions else None,
                         world.get(id_), unified.get(id_), wrist_relative=local.get(id_)) for id_ in range(21))
    bones, angles, palm = hand_geometry(local, unified)
    return HandSkeleton(side, frame.seq, frame.t_ms, wrist_id, joints, bones, angles, palm, scale,
                        scale_method, raw.handedness, _score(raw.handedness_score))


def reconstruct(frame: PoseFrame, threshold: float = .5) -> SkeletonFrame:
    started = perf_counter()
    if frame.seq < 0 or frame.t_ms < 0 or not 0 <= threshold <= 1:
        raise ValueError("Invalid frame sequence, timestamp, or joint confidence threshold.")
    raw = _by_id(frame.landmarks, 33) if frame.tracking != "no_person" else {}
    reliable = {id_: _reliable_world(joint, threshold) for id_, joint in raw.items()}
    origin = _center(reliable, 23, 24)
    points = {id_: canonical_delta(point, origin) if point is not None and origin is not None else None
              for id_, point in reliable.items()}
    hips, shoulders, bones, angles, orientations = body_geometry(points)
    joints = []
    if frame.tracking != "no_person":
        for id_ in range(33):
            joint = raw.get(id_)
            joints.append(Joint(id_, finite(joint.image) if joint else None, finite(joint.world) if joint else None,
                                points.get(id_), _score(joint.visibility) if joint else None, _score(joint.presence) if joint else None))
    left = _hand(frame.left_hand, "left", frame, points)
    right = _hand(frame.right_hand, "right", frame, points)
    status = "low_confidence" if frame.tracking == "tracked" and "torso" not in orientations else frame.tracking
    return SkeletonFrame(frame.seq, frame.t_ms, frame.source, status, tuple(joints), left, right,
                         origin, hips, shoulders, bones, angles, orientations, frame.metrics, (perf_counter() - started) * 1000)
