from dataclasses import dataclass
from pathlib import Path


MODEL_DIR = Path(__file__).resolve().parents[1] / "models"
DEFAULT_HAND_MODEL = MODEL_DIR / "hand_landmarker.task"


@dataclass(frozen=True, slots=True)
class Preset:
    width: int
    height: int
    pose_model: str
    body_size: int
    hand_size: int
    hand_every: int


PRESETS = {
    "performance": Preset(640, 480, "lite", 640, 480, 3),
    "balanced": Preset(960, 540, "lite", 768, 640, 2),
    "quality": Preset(1280, 720, "full", 1280, 1280, 1),
}


def pose_model_path(variant: str) -> Path:
    return MODEL_DIR / f"pose_landmarker_{variant}.task"
