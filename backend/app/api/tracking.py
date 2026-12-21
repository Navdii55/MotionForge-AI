from uuid import UUID

from fastapi import APIRouter, Depends, Request

from ..core.local_access import require_local
from ..schemas.tracking import CaptureStart, SessionRequest, TrackingConfig
from ..services.tracking_worker import TrackingError, TrackingWorker


async def local(request: Request) -> None:
    require_local(request)


router = APIRouter(dependencies=[Depends(local)])


def worker(request: Request) -> TrackingWorker:
    return request.app.state.worker


@router.get("/devices")
@router.get("/cameras")
async def cameras(request: Request):
    return [{"id": str(index), "label": f"Camera {index} (configured)"} for index in worker(request).camera_indices]


@router.post("/tracking/start", status_code=202)
async def start(request: Request, config: TrackingConfig | None = None, session_id: UUID | None = None):
    return worker(request).start(config if config is not None else TrackingConfig(), session_id)


@router.post("/tracking/stop", status_code=202)
async def stop(request: Request, command: SessionRequest | None = None):
    return worker(request).stop(command.session_id if command else None)


@router.get("/tracking/status")
async def status(request: Request):
    return worker(request).status()


@router.patch("/tracking/config")
async def config(request: Request, settings: TrackingConfig, session_id: UUID | None = None):
    return worker(request).patch(settings, session_id)


@router.post("/tracking/calibrate")
async def calibrate(request: Request, command: SessionRequest | None = None):
    return worker(request).calibrate(command.session_id if command else None)


@router.post("/tracking/reset", status_code=202)
async def reset(request: Request, command: SessionRequest | None = None):
    return worker(request).reset(command.session_id if command else None)


@router.get("/tracking/metrics")
async def metrics(request: Request, session_id: UUID | None = None):
    snapshot = worker(request).status()
    if session_id is not None and snapshot["session_id"] != str(session_id):
        raise TrackingError(404, "SESSION_NOT_FOUND", "Tracking session was not found.")
    return snapshot["metrics"]


def _legacy_state(state: str) -> str:
    return "active" if state == "RUNNING" else state.lower()


@router.post("/capture/start", status_code=202)
async def legacy_start(request: Request, command: CaptureStart):
    result = worker(request).start(TrackingConfig(camera_index=int(command.camera_id), width=command.width,
                                                 height=command.height, target_fps=command.target_fps))
    return {"session_id": result["session_id"], "status": _legacy_state(result["state"])}


@router.post("/capture/stop", status_code=202)
async def legacy_stop(request: Request, command: SessionRequest):
    return {"status": _legacy_state(worker(request).stop(command.session_id)["state"])}


@router.get("/capture/status")
async def legacy_status(request: Request):
    snapshot = worker(request).status()
    stats = snapshot["metrics"]
    tracking = snapshot.get("tracking_status")
    return {
        "session_id": snapshot["session_id"] if snapshot["state"] != "IDLE" else None,
        "state": _legacy_state(snapshot["state"]), "measured_fps": stats.get("processed_fps", 0),
        "inference_ms": stats.get("body_inference_ms", 0), "latency_ms": stats.get("capture_to_skeleton_ms") or 0,
        "dropped_frames": stats.get("dropped_frames", 0),
        **({"tracking_state": tracking} if tracking in ("tracked", "low_confidence", "no_person") else {}),
    }


@router.post("/capture/{session_id}/calibrate")
async def legacy_calibrate(request: Request, session_id: UUID):
    return worker(request).calibrate(session_id)


@router.get("/system/metrics")
async def legacy_metrics(request: Request):
    values = worker(request).status()["metrics"]
    return {
        "capture_fps": values.get("capture_fps", 0), "inference_fps": values.get("processed_fps", 0),
        "render_fps": 0, "e2e_latency_ms": values.get("capture_to_skeleton_ms") or 0,
        "latency_scope": "capture_delivery_to_skeleton", "dropped_frames": values.get("dropped_frames", 0),
        **({"cpu_percent": values["cpu_percent"]} if "cpu_percent" in values else {}),
    }
