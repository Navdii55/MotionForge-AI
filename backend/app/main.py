import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .api.health import router as health_router
from .api.streams import router as stream_router
from .api.tracking import router as tracking_router
from .core.config import VERSION, get_camera_indices, get_cors_origins
from .services.broadcast import Broadcast
from .services.tracking_worker import TrackingError, TrackingWorker


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.worker = TrackingWorker(Broadcast(asyncio.get_running_loop()), get_camera_indices())
    logging.getLogger("uvicorn.error").info("MotionForge AI API %s ready at /api/health", app.version)
    try:
        yield
    finally:
        await asyncio.to_thread(app.state.worker.shutdown)


api = FastAPI(title="MotionForge AI", version=VERSION, lifespan=lifespan)
api.state.origins = get_cors_origins()
api.include_router(health_router, prefix="/api")
api.include_router(tracking_router, prefix="/api")
api.include_router(stream_router)


@api.exception_handler(TrackingError)
async def tracking_error(_request: Request, exc: TrackingError) -> JSONResponse:
    response = {"code": exc.code, "message": str(exc)}
    if exc.details is not None:
        response["details"] = exc.details
    return JSONResponse(status_code=exc.status, content=response)


@api.exception_handler(RequestValidationError)
async def validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    fields = [{"field": ".".join(map(str, item["loc"])), "issue": item["type"]} for item in exc.errors()]
    return JSONResponse(status_code=422, content={"code": "INVALID_REQUEST", "message": "Request validation failed.",
                                                 "details": {"fields": fields}})


@api.exception_handler(HTTPException)
async def http_error(_request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": f"HTTP_{exc.status_code}", "message": exc.detail},
        headers=exc.headers,
    )


@api.exception_handler(Exception)
async def server_error(_request: Request, _exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"code": "INTERNAL_ERROR", "message": "Internal server error"},
    )


app = CORSMiddleware(api, allow_origins=api.state.origins, allow_methods=["GET", "POST", "PATCH"],
                     allow_headers=["Content-Type"])
