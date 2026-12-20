from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


type Width = Annotated[int, Field(ge=160, le=1920)]
type Height = Annotated[int, Field(ge=120, le=1080)]
type CaptureFPS = Annotated[int, Field(ge=1, le=60)]
type Confidence = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
type Smoothing = Literal["off", "responsive", "balanced", "stable"]


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class PreviewConfig(Settings):
    max_width: Annotated[int, Field(ge=160, le=1280)] = 640
    max_height: Annotated[int, Field(ge=120, le=720)] = 480
    jpeg_quality: Annotated[int, Field(ge=30, le=95)] = 75
    fps: Annotated[int, Field(ge=1, le=30)] = 12
    mirror: bool = False
    body_overlay: bool = False
    hand_overlay: bool = False


class TrackingConfig(Settings):
    camera_index: Annotated[int, Field(ge=0, le=15)] = 0
    camera_backend: Literal["auto", "dshow", "msmf"] = "auto"
    preset: Literal["performance", "balanced", "quality"] = "performance"
    width: Width | None = None
    height: Height | None = None
    target_fps: CaptureFPS | None = None
    pose_model: Literal["lite", "full", "heavy"] | None = None
    hands: bool = False
    hand_every: Annotated[int, Field(ge=1, le=30)] | None = None
    adaptive: bool = False
    adaptive_target_fps: CaptureFPS = 24
    smoothing: Smoothing = "balanced"
    bone_stabilization: bool = False
    auto_calibrate: bool = False
    detection_confidence: Confidence = .5
    presence_confidence: Confidence = .5
    tracking_confidence: Confidence = .5
    landmark_confidence: Confidence = .5
    preview: PreviewConfig = Field(default_factory=PreviewConfig)


RUNTIME_FIELDS = frozenset({"smoothing", "bone_stabilization", "auto_calibrate", "preview"})


class SessionRequest(Settings):
    session_id: UUID | None = None


class CaptureStart(Settings):
    camera_id: Annotated[str, Field(pattern=r"^(?:[0-9]|1[0-5])$")]
    width: Width
    height: Height
    target_fps: CaptureFPS
