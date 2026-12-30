import math
from dataclasses import dataclass
from typing import Literal

from mediapipe.tasks.python.components.containers.landmark import Landmark as WorldLandmark, NormalizedLandmark
from mediapipe.tasks.python.vision import PoseLandmarkerResult

type XYZ = tuple[float, float, float]
type Side = Literal["left", "right"]


@dataclass(frozen=True, slots=True)
class Landmark:
    id: int
    image: XYZ | None
    world: XYZ | None
    visibility: float | None
    presence: float | None

    def reliable(self, threshold: float) -> bool:
        return self.image is not None and all(
            score is not None and score >= threshold for score in (self.visibility, self.presence)
        )


@dataclass(frozen=True, slots=True)
class HandLandmark:
    id: int
    image: XYZ | None
    world: XYZ | None


@dataclass(frozen=True, slots=True)
class HandPose:
    landmarks: tuple[HandLandmark, ...]
    handedness: Side | None
    handedness_score: float | None
    seq: int | None = None
    t_ms: int | None = None


@dataclass(frozen=True, slots=True)
class PoseMetrics:
    inference_ms: float
    inference_fps: float
    hand_ms: float | None = None
    processing_ms: float | None = None
    hand_every: int | None = None
    body_input_edge: int | None = None


@dataclass(frozen=True, slots=True)
class PoseFrame:
    seq: int
    t_ms: int
    source: Literal["webcam", "video"]
    tracking: Literal["tracked", "low_confidence", "no_person"]
    landmarks: tuple[Landmark, ...]
    metrics: PoseMetrics
    coordinate_system: Literal["MEDIAPIPE_RAW"] = "MEDIAPIPE_RAW"
    left_hand: HandPose | None = None
    right_hand: HandPose | None = None


def _xyz(landmark: NormalizedLandmark | WorldLandmark) -> XYZ | None:
    x, y, z = landmark.x, landmark.y, landmark.z
    if all(value is not None and math.isfinite(value) for value in (x, y, z)):
        return x, y, z
    return None


def _probability(value: float | None) -> float | None:
    return value if value is not None and 0 <= value <= 1 else None


def map_landmarks(result: PoseLandmarkerResult) -> tuple[Landmark, ...]:
    if not result.pose_landmarks and not result.pose_world_landmarks:
        return ()
    if len(result.pose_landmarks) != 1 or len(result.pose_world_landmarks) != 1:
        raise RuntimeError("Expected one set of image and world pose landmarks.")
    image, world = result.pose_landmarks[0], result.pose_world_landmarks[0]
    if len(image) != 33 or len(world) != 33:
        raise RuntimeError("Expected 33 image and world pose landmarks.")
    return tuple(
        Landmark(i, _xyz(point), _xyz(world[i]), _probability(point.visibility), _probability(point.presence))
        for i, point in enumerate(image)
    )
