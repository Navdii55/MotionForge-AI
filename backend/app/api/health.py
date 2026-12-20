from fastapi import APIRouter, Request

from ..core.config import VERSION
from ..services.tracking_worker import available_models


router = APIRouter()


@router.get("/health")
async def health(request: Request):
    worker = request.app.state.worker
    models = available_models()
    state = worker.status()["state"]
    return {
        "status": "degraded" if state == "ERROR" or not any(models[k] for k in ("lite", "full", "heavy")) else "ok",
        "version": VERSION,
        "engine": {"available": True, "models": models, "worker_state": state,
                   "streaming_ready": state != "ERROR" and any(models[k] for k in ("lite", "full", "heavy")),
                   "transports": ["websocket", "mjpeg"], "pose_versions": [1, 2],
                   "features": ["body", "hands", "reconstruction", "calibration", "smoothing", "bone_stabilization"]},
        "capabilities": {
            "webcam": False,
            "video_upload": False,
            "pose_landmarker": False,
            "hand_landmarker": False,
            "face_landmarker": False,
            "calibration": False,
            "recordings": False,
            "settings": False,
            "exporters": {"json": False, "csv": False, "bvh": False, "glb": False, "fbx": False},
        },
    }
