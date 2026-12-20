import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .api.health import router
from .core.config import VERSION, get_cors_origins


@asynccontextmanager
async def lifespan(app: FastAPI):
    logging.getLogger("uvicorn.error").info("MotionForge AI API %s ready at /api/health", app.version)
    yield


api = FastAPI(title="MotionForge AI", version=VERSION, lifespan=lifespan)
api.include_router(router, prefix="/api")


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


app = CORSMiddleware(api, allow_origins=get_cors_origins(), allow_headers=["Content-Type"])
