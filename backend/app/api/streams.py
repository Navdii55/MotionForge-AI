import asyncio
from contextlib import suppress
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import Field, ValidationError, model_validator

from ..core.local_access import require_local
from ..schemas.tracking import Settings
from ..services.broadcast import ClientLimit, Stream
from ..services.tracking_worker import TrackingError, TrackingWorker


router = APIRouter()
SEND_DEADLINE = 2
HEARTBEAT = 1


class PoseOptions(Settings):
    session_id: UUID
    version: Annotated[int, Field(ge=1, le=2)] = 1
    raw: bool = False
    compact: bool = False

    @model_validator(mode="after")
    def raw_requires_version_two(self):
        if self.raw and self.version != 2:
            raise ValueError("Raw coordinates require protocol version 2.")
        if self.compact and (self.version != 2 or self.raw):
            raise ValueError("Compact mode requires version 2 without raw coordinates.")
        return self


async def _next(queue):
    try:
        return await asyncio.wait_for(queue.get(), HEARTBEAT)
    except TimeoutError:
        return None


@router.websocket("/ws/pose")
async def pose_stream(socket: WebSocket):
    try:
        require_local(socket)
    except TrackingError:
        await socket.close(code=1008)
        return
    worker: TrackingWorker = socket.app.state.worker
    try:
        options = PoseOptions.model_validate(dict(socket.query_params))
        worker.active_stream(options.session_id)
        session_id = str(options.session_id)
        stream: Stream = ("pose1" if options.version == 1 else "pose2_raw" if options.raw
                          else "pose2_compact" if options.compact else "pose2")
        with worker.hub.subscribe(session_id, stream) as queue:
            await socket.accept()
            await asyncio.wait_for(socket.send_json({"type": "status", "session_id": session_id, "state": "starting"}), SEND_DEADLINE)
            incoming = asyncio.create_task(socket.receive())
            last_seq = last_ms = -1
            try:
                while True:
                    packet = await _next(queue)
                    if incoming.done():
                        if incoming.result()["type"] != "websocket.disconnect":
                            await socket.close(code=1008, reason="Pose stream is read-only")
                        return
                    state, revision, tracking, error = worker.stream_state(session_id)
                    if state in ("IDLE", "STOPPING", "ERROR"):
                        message = ({"type": "error", **error} if error else {"type": "status", "state": "stopped"})
                        await asyncio.wait_for(socket.send_json({"session_id": session_id, **message}), SEND_DEADLINE)
                        await socket.close(code=1011 if error else 1000)
                        return
                    if packet is None or packet.data is None:
                        await asyncio.wait_for(socket.send_json({"type": "status", "session_id": session_id,
                                                                 "state": tracking or "starting"}), SEND_DEADLINE)
                    elif packet.fresh() and packet.revision == revision and packet.seq > last_seq and packet.t_ms > last_ms:
                        await asyncio.wait_for(socket.send_text(packet.data), SEND_DEADLINE)
                        worker.hub.sent_pose(packet)
                        last_seq, last_ms = packet.seq, packet.t_ms
            finally:
                incoming.cancel()
                with suppress(asyncio.CancelledError, WebSocketDisconnect):
                    await incoming
    except (ValidationError, TrackingError, ClientLimit) as exc:
        if isinstance(exc, ValidationError):
            code, message, close_code = "INVALID_STREAM_OPTIONS", "Use a session UUID and version 1 or 2. Raw and compact each require v2 and cannot be combined.", 1008
        elif isinstance(exc, ClientLimit):
            code, message, close_code = "CLIENT_LIMIT", "The local stream client limit has been reached.", 1013
        else:
            code, message, close_code = exc.code, str(exc), 1008
        with suppress(WebSocketDisconnect, OSError, TimeoutError):
            await socket.accept()
            await asyncio.wait_for(socket.send_json({"type": "error", "code": code, "message": message}), SEND_DEADLINE)
            await socket.close(code=close_code)
    except TimeoutError:
        with suppress(WebSocketDisconnect, OSError, TimeoutError):
            await asyncio.wait_for(socket.close(code=1013, reason="Stream send timed out"), SEND_DEADLINE)
    except (WebSocketDisconnect, OSError):
        pass


class CameraPreview(StreamingResponse):
    def __init__(self, worker: TrackingWorker, session_id: str):
        self.worker = worker
        self.session_id = session_id
        super().__init__(iter(()), media_type="multipart/x-mixed-replace; boundary=frame",
                         headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})

    async def parts(self, queue):
        last_seq = -1
        while True:
            packet = await _next(queue)
            state, revision, _, _ = self.worker.stream_state(self.session_id)
            if state not in ("STARTING", "RUNNING"):
                yield b"--frame--\r\n"
                return
            if packet is not None and packet.data is not None and packet.fresh() and packet.revision == revision and packet.seq > last_seq:
                last_seq = packet.seq
                yield packet.data

    async def __call__(self, scope, receive, send):
        async def bounded_send(message):
            await asyncio.wait_for(send(message), SEND_DEADLINE)

        try:
            with self.worker.hub.subscribe(self.session_id, "preview") as queue:
                self.body_iterator = self.parts(queue)
                watch = asyncio.create_task(self.listen_for_disconnect(receive))
                stream = asyncio.create_task(self.stream_response(bounded_send))
                try:
                    await asyncio.wait((watch, stream), return_when=asyncio.FIRST_COMPLETED)
                    if stream.done():
                        await stream
                except TimeoutError:
                    with suppress(OSError, TimeoutError):
                        await bounded_send({"type": "http.response.body", "body": b"", "more_body": False})
                except OSError:
                    pass
                finally:
                    stream.cancel()
                    watch.cancel()
                    await asyncio.gather(stream, watch, return_exceptions=True)
                    await self.body_iterator.aclose()
        except ClientLimit:
            await JSONResponse({"code": "CLIENT_LIMIT", "message": "The local stream client limit has been reached."},
                               status_code=429)(scope, receive, send)


@router.get("/api/capture/{session_id}/preview")
async def preview(request: Request, session_id: UUID):
    require_local(request)
    worker = request.app.state.worker
    worker.active_stream(session_id)
    return CameraPreview(worker, str(session_id))
