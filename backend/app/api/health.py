from fastapi import APIRouter

from ..core.config import VERSION


router = APIRouter()


@router.get("/health")
async def health():
    return {
        "status": "ok",
        "version": VERSION,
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
