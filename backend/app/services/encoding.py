import json
from dataclasses import asdict
from math import isfinite

import cv2

from backend.engine.capture import CaptureFrame
from backend.engine.geometry import finite
from backend.engine.overlay import Overlay, draw_overlay
from backend.engine.pose import PoseFrame
from backend.engine.skeleton import Bone, HandSkeleton, Joint, body_landmarks_v1
from backend.engine.stabilization import StabilizedFrame

from ..schemas.tracking import PreviewConfig
from .broadcast import Stream


def _finite_json(value):
    if isinstance(value, float):
        return value if isfinite(value) else None
    if isinstance(value, dict):
        return {key: _finite_json(item) for key, item in value.items()}
    if isinstance(value, (tuple, list)):
        return [_finite_json(item) for item in value]
    return value


def _dump(payload: dict) -> str:
    try:
        return json.dumps(payload, separators=(",", ":"), allow_nan=False)
    except ValueError:
        return json.dumps(_finite_json(payload), separators=(",", ":"), allow_nan=False)


def _bones(bones: tuple[Bone, ...]) -> list[dict]:
    return [{"parent": b.parent, "child": b.child, "direction": b.direction, "length_m": b.length_m} for b in bones]


def _joints(raw: tuple[Joint, ...], current: tuple[Joint, ...], smoothing: bool) -> list[dict]:
    by_id = {joint.id: joint for joint in raw}
    result = []
    for joint in current:
        original = by_id.get(joint.id)
        world = finite(joint.position)
        entry = {"id": joint.id, "image": finite(joint.raw_image), "world": world, "valid": joint.valid and world is not None,
                 "canonical": finite(original.position) if original else None}
        if joint.visibility is not None:
            entry["visibility"] = joint.visibility
        if joint.presence is not None:
            entry["presence"] = joint.presence
        if joint.confidence is not None:
            entry["confidence"] = joint.confidence
        if smoothing:
            entry["stabilized"] = world
        result.append(entry)
    return result


def _hand(raw: HandSkeleton | None, current: HandSkeleton | None, smoothing: bool) -> dict | None:
    if current is None:
        return None
    return {
        "seq": current.seq, "t_ms": current.t_ms, "body_wrist_id": current.wrist_id,
        "model_handedness": current.model_handedness, "handedness_score": current.handedness_score,
        "scale": current.scale, "scale_method": current.scale_method,
        "palm": asdict(current.palm) if current.palm else None,
        "landmarks": _joints(raw.joints if raw else (), current.joints, smoothing),
        "wrist_relative": {joint.id: finite(joint.wrist_relative) for joint in current.joints},
        "bones": _bones(current.bones),
        "angles_deg": {name: angle.degrees for name, angle in current.angles.items()},
    }


def _raw(joints: tuple[Joint, ...]) -> list[dict]:
    return [{"id": joint.id, "image": finite(joint.raw_image), "world": finite(joint.raw_world)} for joint in joints]


def encode_pose(streams: set[Stream], session_id: str, motion: StabilizedFrame,
                calibrated: bool, metrics: dict) -> dict[Stream, str]:
    current, raw = motion.filtered, motion.raw
    payload = {
        "type": "pose", "schema_version": 1, "session_id": session_id, "seq": current.seq, "t_ms": current.t_ms,
        "source": "live", "coordinate_system": current.coordinate_system, "tracking": current.tracking,
        "metrics": {"inference_ms": current.inference.inference_ms},
    }
    if streams & {"pose1", "pose2", "pose2_raw"}:
        legacy = []
        for item in body_landmarks_v1(current):
            if not isfinite(item["confidence"]) or not 0 <= item["confidence"] <= 1:
                continue
            world = finite(item["world"])
            legacy.append({**item, "image": finite(item["image"]), "world": world, "valid": item["valid"] and world is not None})
        payload.update(landmarks=legacy, rotations={})
    output = {}
    if "pose1" in streams and isfinite(current.inference.inference_ms) and current.inference.inference_ms >= 0:
        output["pose1"] = _dump(payload)
    if streams & {"pose2", "pose2_raw", "pose2_compact"}:
        smoothing = motion.preset != "off"
        payload.update(
            schema_version=2, frame_id=current.seq, calibration={"calibrated": calibrated},
            smoothing={"preset": motion.preset, "enabled": smoothing, "bone_stabilization": motion.bone_enabled and smoothing},
            body=_joints(raw.body, current.body, smoothing), bones=_bones(current.bones),
            centers={"hips": current.hip_center, "shoulders": current.shoulder_center},
            angles_deg={name: angle.degrees for name, angle in current.angles.items()},
            hands={"left": _hand(raw.left_hand, current.left_hand, smoothing),
                   "right": _hand(raw.right_hand, current.right_hand, smoothing)},
            metrics={**metrics, "inference_ms": current.inference.inference_ms},
        )
        if "pose2" in streams:
            output["pose2"] = _dump(payload)
        if "pose2_raw" in streams:
            payload["raw"] = {"body": _raw(raw.body), "hands": {
                "left": _raw(raw.left_hand.joints) if raw.left_hand else None,
                "right": _raw(raw.right_hand.joints) if raw.right_hand else None,
            }}
            output["pose2_raw"] = _dump(payload)
        if "pose2_compact" in streams:
            output["pose2_compact"] = _dump({key: value for key, value in payload.items()
                                             if key not in ("landmarks", "rotations", "raw")})
    return output


def encode_preview(frame: CaptureFrame, pose: PoseFrame | None, cfg: PreviewConfig, threshold: float) -> bytes:
    height, width = frame.bgr.shape[:2]
    factor = min(1, cfg.max_width / width, cfg.max_height / height)
    image = frame.bgr if factor == 1 else cv2.resize(frame.bgr, (max(1, round(width * factor)), max(1, round(height * factor))),
                                                    interpolation=cv2.INTER_AREA)
    if pose is not None and (cfg.body_overlay or cfg.hand_overlay):
        image = draw_overlay(image, pose, Overlay(body=cfg.body_overlay, mirrored=cfg.mirror), threshold, [], hands=cfg.hand_overlay)
    elif cfg.mirror:
        image = cv2.flip(image, 1)
    ok, jpeg = cv2.imencode(".jpg", image, (cv2.IMWRITE_JPEG_QUALITY, cfg.jpeg_quality))
    if not ok:
        raise RuntimeError("JPEG encoding failed.")
    header = (f"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: {jpeg.nbytes}\r\n"
              f"X-Frame-Id: {frame.seq}\r\nX-Timestamp-Ms: {frame.t_ms}\r\n\r\n").encode("ascii")
    return b"".join((header, jpeg, b"\r\n"))
