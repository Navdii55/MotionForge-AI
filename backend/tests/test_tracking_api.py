import asyncio
import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
from dataclasses import replace
from threading import Event
from time import monotonic, perf_counter, sleep
from types import SimpleNamespace
from uuid import uuid4

import numpy as np
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend.app.api.streams import CameraPreview
from backend.app.main import app
from backend.app.schemas.tracking import PreviewConfig, TrackingConfig
from backend.app.services import tracking_worker
from backend.app.services.broadcast import MAX_CLIENTS, Broadcast, ClientLimit, Packet
from backend.app.services.encoding import encode_pose, encode_preview
from backend.app.services.tracking_worker import TrackingWorker
from backend.engine.capture import CameraError, CameraShutdownError, CaptureFrame
from backend.engine.skeleton import reconstruct
from backend.engine.stabilization import Stabilizer
from backend.tests.test_skeleton import body, hand, pose


@pytest.fixture
def hardware(monkeypatch):
    rig = SimpleNamespace(opens=0, releases=0, graphs=0, graph_releases=0, seq=0,
                          lost=False, failure=None, release_gate=Event())
    rig.release_gate.set()
    models = dict(lite=True, full=True, heavy=False, hands=True)
    rig.models = models
    monkeypatch.setattr(tracking_worker, "available_models", lambda: models)
    monkeypatch.setenv("MOTIONFORGE_CAMERA_INDICES", "0")

    @contextmanager
    def open_camera(*args, **kwargs):
        if rig.failure == "camera":
            raise CameraError("Mock camera unavailable")
        rig.opens += 1
        closed = Event()
        try:
            yield SimpleNamespace(close=lambda **kwargs: closed.set(), closed=closed, on_frame=kwargs["on_frame"])
        finally:
            rig.release_gate.wait(2)
            rig.releases += 1
            if rig.failure == "release":
                raise CameraShutdownError("Mock driver remains blocked")

    def track(source, **kwargs):
        rig.graphs += 1
        image = np.zeros((48, 64, 3), dtype=np.uint8)
        try:
            while not source.closed.wait(.012):
                if rig.failure == "inference":
                    raise ValueError("Mock graph failed")
                rig.seq += 1
                seq, timestamp = rig.seq, rig.seq * 32
                have_hands = kwargs["hand_model"] is not None and not rig.lost
                result = pose(landmarks=() if rig.lost else body(),
                              left=hand("left", seq, timestamp) if have_hands else None,
                              right=hand("right", seq, timestamp) if have_hands else None,
                              tracking="no_person" if rig.lost else "tracked")
                frame = CaptureFrame(seq, timestamp, image, perf_counter())
                source.on_frame(frame)
                yield frame, replace(
                    result, seq=seq, t_ms=timestamp, source="webcam")
        finally:
            rig.graph_releases += 1

    monkeypatch.setattr(tracking_worker, "open_latest_camera", open_camera)
    monkeypatch.setattr(tracking_worker, "track_frames", track)
    return rig


def client():
    return TestClient(app, base_url="http://127.0.0.1:8000", headers={"Host": "127.0.0.1:8000"},
                      client=("127.0.0.1", 50100))


def until(http, predicate):
    deadline = monotonic() + 3
    while monotonic() < deadline:
        status = http.get("/api/tracking/status").json()
        if predicate(status):
            return status
        sleep(.015)
    pytest.fail(f"Tracking condition timed out: {status}")


def start(http, **config):
    response = http.post("/api/tracking/start", json=config)
    assert response.status_code == 202, response.text
    return response.json()["session_id"]


def socket_frame(ws, predicate=lambda frame: True):
    for _ in range(25):
        message = ws.receive_json()
        if message["type"] == "pose" and predicate(message):
            return message
        assert message["type"] != "error", message
    pytest.fail("No matching pose packet")


def test_concurrent_start_repeated_stop_and_reopen(hardware):
    with client() as http:
        assert http.get("/api/tracking/status").json()["state"] == "IDLE"
        assert http.get("/api/cameras").json() == [{"id": "0", "label": "Camera 0 (configured)"}]
        with ThreadPoolExecutor(2) as pool:
            replies = list(pool.map(lambda width: http.post("/api/tracking/start", json={"width": width}), (640, 960)))
        assert sorted(reply.status_code for reply in replies) == [202, 409]
        winning = next(reply.json() for reply in replies if reply.status_code == 202)
        assert start(http, width=winning["configuration"]["width"]) == winning["session_id"]
        running = until(http, lambda status: status["state"] == "RUNNING")
        assert running["camera"]["actual_width"] == 64 and hardware.opens == 1
        hardware.release_gate.clear()
        try:
            for _ in range(2):
                assert http.post("/api/tracking/stop").json()["state"] == "STOPPING"
            assert http.post("/api/tracking/start").status_code == 409
        finally:
            hardware.release_gate.set()
        until(http, lambda status: status["state"] == "IDLE")
        assert http.post("/api/tracking/stop").json()["state"] == "IDLE"
        assert start(http) != winning["session_id"]
        until(http, lambda status: status["state"] == "RUNNING")
    assert hardware.opens == hardware.releases == hardware.graph_releases == 2


def test_switching_presets_releases_worker_and_preserves_quality_inputs(hardware):
    with client() as http:
        first = start(http, preset="performance", hands=True)
        low = until(http, lambda s: s["state"] == "RUNNING")
        assert low["active_pose_model"] == "lite" and low["camera"]["requested_width"] == 640
        assert http.patch("/api/tracking/config", json={"preset": "quality"}).status_code == 409
        http.post("/api/tracking/stop", json={"session_id": first})
        until(http, lambda s: s["state"] == "IDLE")
        second = start(http, preset="quality", hands=True)
        high = until(http, lambda s: s["state"] == "RUNNING")
        assert second != first and hardware.opens == 2 and hardware.releases == 1
        assert high["active_pose_model"] == "full" and high["camera"]["requested_width"] == 1280
    assert hardware.opens == hardware.releases == hardware.graph_releases == 2


def test_slow_preview_cannot_back_up_inference_or_publish_after_stop(hardware, monkeypatch):
    entered, release = Event(), Event()
    calls = []

    def slow_encode(frame, pose, *args):
        calls.append(frame.seq)
        entered.set()
        assert release.wait(3)
        return b"JPEG"

    monkeypatch.setattr(tracking_worker, "encode_preview", slow_encode)

    async def check():
        hub = Broadcast(asyncio.get_running_loop())
        worker = TrackingWorker(hub, (0,))
        session_id = uuid4()
        with hub.subscribe(str(session_id), "preview") as queue:
            try:
                worker.start(TrackingConfig(preview=PreviewConfig(body_overlay=True, fps=30)), session_id)
                assert await asyncio.to_thread(entered.wait, 2)
                count = worker.status()["frame_count"]
                for _ in range(40):
                    if worker.status()["frame_count"] >= count + 4:
                        break
                    await asyncio.sleep(.02)
                assert worker.status()["frame_count"] >= count + 4 and len(calls) == 1
                worker.stop(session_id)
                assert (await asyncio.wait_for(queue.get(), 2)).data is None
            finally:
                release.set()
                await asyncio.to_thread(worker.shutdown)
            assert queue.empty() or queue.get_nowait().data is None
        assert hardware.opens == hardware.releases == 1

    asyncio.run(check())


def test_clean_preview_uses_capture_and_compact_mode_keeps_v2_geometry(hardware):
    async def check():
        hub = Broadcast(asyncio.get_running_loop())
        worker = TrackingWorker(hub, (0,))
        session_id = uuid4()
        with hub.subscribe(str(session_id), "preview") as queue:
            try:
                worker.start(TrackingConfig(), session_id)
                result = await asyncio.wait_for(queue.get(), 2)
                assert result.data.startswith(b"--frame\r\n") and result.fresh()
            finally:
                await asyncio.to_thread(worker.shutdown)
        assert not Packet(str(session_id), 0, 0, 0, b"stale", perf_counter() - 1).fresh()

    asyncio.run(check())
    motion = Stabilizer().apply(reconstruct(pose(left=hand("left"), right=hand("right"))))
    variants = encode_pose({"pose2", "pose2_compact"}, "session", motion, False, {})
    full, compact = (json.loads(variants[name]) for name in ("pose2", "pose2_compact"))
    assert full.pop("landmarks")
    assert full.pop("rotations") == {}
    assert compact == full and len(variants["pose2_compact"]) < len(variants["pose2"])


def test_browser_session_id_does_not_adopt_an_identically_configured_camera(hardware):
    session = uuid4()
    other = uuid4()
    with client() as http:
        path = f"/api/tracking/start?session_id={session}"
        assert http.post(path).json()["session_id"] == str(session)
        assert http.post(path).json()["session_id"] == str(session)
        assert http.post(path, json={"width": 960}).json()["code"] == "SESSION_CONFIG_CONFLICT"
        assert http.post(f"/api/tracking/start?session_id={other}").json()["code"] == "CAMERA_BUSY"
        assert http.patch(f"/api/tracking/config?session_id={other}", json={"smoothing": "off"}).status_code == 404
        assert http.get(f"/api/tracking/metrics?session_id={other}").status_code == 404
        assert http.post("/api/tracking/stop", json={"session_id": str(other)}).status_code == 404
        assert http.get("/api/tracking/status").json()["session_id"] == str(session)


@pytest.mark.parametrize("payload,code,status", [
    ({"camera_index": 1}, "CAMERA_NOT_CONFIGURED", 422),
    ({"camera_index": -1}, "INVALID_REQUEST", 422),
    ({"source": "arbitrary.mp4"}, "INVALID_REQUEST", 422),
    ({"preview": {"fps": 60}}, "INVALID_REQUEST", 422),
    ({"pose_model": "heavy"}, "MODEL_UNAVAILABLE", 503),
])
def test_rejects_invalid_configuration(hardware, payload, code, status):
    with client() as http:
        response = http.post("/api/tracking/start", json=payload)
        assert (response.status_code, response.json()["code"]) == (status, code)
    assert hardware.opens == 0


@pytest.mark.parametrize("failure,code,releases", [
    ("camera", "CAMERA_UNAVAILABLE", 0), ("inference", "TRACKING_FAILED", 1),
])
def test_camera_and_inference_errors_are_structured_and_retryable(hardware, failure, code, releases):
    with client() as http:
        hardware.failure = failure
        start(http)
        error = until(http, lambda status: status["state"] == "ERROR")
        assert error["error"]["code"] == code
        assert hardware.releases == releases
        hardware.failure = None
        start(http)
        until(http, lambda status: status["state"] == "RUNNING")
    assert hardware.releases == releases + 1


def test_stopping_closes_stream_and_quarantines_stuck_camera(hardware):
    with client() as http:
        session = start(http)
        with http.websocket_connect(f"/ws/pose?session_id={session}", headers={"Origin": "http://localhost:3000"}) as ws:
            assert socket_frame(ws)["session_id"] == session
            hardware.failure = "release"
            assert http.post("/api/tracking/stop", json={"session_id": session}).status_code == 202
            for _ in range(8):
                end = ws.receive_json()
                if end["type"] == "error" or end.get("state") == "stopped":
                    break
            assert end.get("code") == "CAMERA_RELEASE_FAILED" or end.get("state") == "stopped"
            with pytest.raises(WebSocketDisconnect):
                ws.receive_json()
        error = until(http, lambda status: status["state"] == "ERROR")
        assert error["error"]["code"] == "CAMERA_RELEASE_FAILED"
        reply = http.post("/api/tracking/start")
        assert reply.status_code == 503 and reply.json()["code"] == "WORKER_UNAVAILABLE"


def test_runtime_calibration_reset_tracking_loss_and_both_protocols(hardware):
    with client() as http:
        session = start(http, hands=True)
        url = f"/ws/pose?session_id={session}"
        with http.websocket_connect(url) as old, http.websocket_connect(url + "&version=2&raw=true") as current:
            legacy, frame = socket_frame(old), socket_frame(current)
            assert legacy["schema_version"] == 1 and legacy["landmarks"] and legacy["rotations"] == {}
            assert frame["schema_version"] == 2 and frame["frame_id"] == frame["seq"]
            assert frame["coordinate_system"] == "RH_Y_UP_HIP_RELATIVE"
            assert frame["hands"]["left"]["body_wrist_id"] == 15
            assert frame["hands"]["right"]["body_wrist_id"] == 16
            assert frame["hands"]["left"]["landmarks"][0]["id"] == 0
            assert all("confidence" not in item for item in frame["hands"]["left"]["landmarks"])
            assert frame["raw"]["hands"]["left"] and frame["body"][0]["stabilized"] is not None
            assert http.patch("/api/tracking/config", json={"width": 1280}).json()["code"] == "RESTART_REQUIRED"
            changed = http.patch("/api/tracking/config", json={"smoothing": "off", "preview": {"mirror": True}}).json()
            assert changed["configuration"]["preview"]["mirror"] is True
            assert changed["configuration"]["preview"]["fps"] == 12
            filtered_off = socket_frame(current, lambda item: not item["smoothing"]["enabled"])
            assert filtered_off["seq"] > frame["seq"] and filtered_off["t_ms"] > frame["t_ms"]
            assert "stabilized" not in filtered_off["body"][0]
            calibrated = http.post("/api/tracking/calibrate", json={"session_id": session})
            assert calibrated.json()["calibrated"], calibrated.text
            measurements = http.get("/api/tracking/status").json()["calibration"]["measurements"]
            assert measurements["shoulder_width_m"] > 0 and len(measurements["leg_lengths_m"]) == 2
            assert socket_frame(current, lambda item: item["calibration"]["calibrated"])
            assert http.post("/api/tracking/reset").status_code == 202
            until(http, lambda status: not status["reset_pending"])
            assert hardware.opens == 1 and hardware.graphs == 2 and hardware.graph_releases == 1
            hardware.lost = True
            lost = socket_frame(current, lambda item: item["tracking"] == "no_person")
            assert not lost["landmarks"] and lost["hands"] == {"left": None, "right": None}
            assert not lost["calibration"]["calibrated"] and lost["seq"] > filtered_off["seq"]
            assert http.post("/api/tracking/calibrate").json()["code"] == "CALIBRATION_REJECTED"
        until(http, lambda status: status["metrics"]["websocket_clients"] == 0)


def test_origins_bad_sessions_and_stream_validation(hardware):
    with client() as http:
        assert http.get("/api/cameras", headers={"Origin": "https://foreign.example"}).status_code == 403
        assert http.get("/api/cameras", headers={"Host": "foreign.example"}).status_code == 403
        assert http.get("/api/cameras", headers={"Origin": "http://localhost:3000"}).status_code == 200
        session = start(http)
        path = f"/ws/pose?session_id={session}"
        with pytest.raises(WebSocketDisconnect):
            with http.websocket_connect(path, headers={"Origin": "https://foreign.example"}):
                pytest.fail("Unexpected connection from an unknown origin")
        for suffix, code in [(f"?session_id={uuid4()}", "SESSION_NOT_FOUND"), (f"?session_id={session}&raw=true", "INVALID_STREAM_OPTIONS")]:
            with http.websocket_connect("/ws/pose" + suffix) as stream:
                assert stream.receive_json()["code"] == code
        assert http.get(f"/api/capture/{uuid4()}/preview").status_code == 404


def test_serialization_discards_nonfinite_values_in_all_namespaces():
    raw = reconstruct(pose(left=hand("left")))
    stab = Stabilizer("off").apply(raw)
    invalid = replace(stab.filtered.body[0], position=(float("inf"), 0., 0.), visibility=float("nan"))
    packet = encode_pose({"pose2_raw"}, "session", replace(stab, filtered=replace(stab.filtered, body=(invalid, *stab.filtered.body[1:]))),
                         False, {"unavailable": float("nan")})["pose2_raw"]
    data = json.loads(packet)
    assert "NaN" not in packet and "Infinity" not in packet
    assert data["body"][0]["world"] is None and not data["body"][0]["valid"]
    assert data["body"][0]["visibility"] is None and data["metrics"]["unavailable"] is None
    assert data["hands"]["left"] is not None and data["hands"]["right"] is None


def test_handoff_is_bounded_and_slow_readers_do_not_delay_fast_readers():
    async def check():
        hub = Broadcast(asyncio.get_running_loop())
        with ExitStack() as subscriptions:
            fast, slow, *_ = [subscriptions.enter_context(hub.subscribe("one", "pose2")) for _ in range(MAX_CLIENTS)]
            with pytest.raises(ClientLimit), hub.subscribe("one", "preview"):
                pytest.fail("Client limit was bypassed")
            for i in range(5):
                for j in range(20):
                    seq = 20 * i + j
                    hub.publish({"pose2": Packet("one", 0, seq, seq, str(seq))})
                await asyncio.sleep(0)
                assert fast.get_nowait().seq == seq and slow.qsize() == 1
            assert slow.get_nowait().seq == 99
        assert hub.streams("one") == set()
    asyncio.run(check())


def test_two_preview_consumers_receive_shared_multipart_bytes_and_disconnect():
    async def check():
        hub = Broadcast(asyncio.get_running_loop())
        session = "preview-session"
        worker = SimpleNamespace(hub=hub, stream_state=lambda _: ("RUNNING", 2, "tracked", None))
        multipart = encode_preview(CaptureFrame(4, 120, np.zeros((48, 64, 3), dtype=np.uint8)), pose(), PreviewConfig(), .5)
        disconnects, replies = [asyncio.Event(), asyncio.Event()], [[], []]

        async def consume(i):
            async def receive():
                await disconnects[i].wait()
                return {"type": "http.disconnect"}

            async def send(message):
                replies[i].append(message)
                if message.get("body"):
                    disconnects[i].set()

            await CameraPreview(worker, session)({}, receive, send)

        tasks = [asyncio.create_task(consume(i)) for i in range(2)]
        await asyncio.sleep(0)
        assert hub.counts(session)[1] == 2
        hub.publish({"preview": Packet(session, 2, 4, 120, multipart)})
        await asyncio.wait_for(asyncio.gather(*tasks), 2)
        assert hub.counts(session)[1] == 0
        for reply in replies:
            assert (b"content-type", b"multipart/x-mixed-replace; boundary=frame") in reply[0]["headers"]
            assert reply[1]["body"] is multipart
        headers, jpeg = multipart.split(b"\r\n\r\n", 1)
        assert b"--frame\r\nContent-Type: image/jpeg" in headers
        assert b"X-Frame-Id: 4" in headers and b"X-Timestamp-Ms: 120" in headers
        assert jpeg.startswith(b"\xff\xd8") and jpeg.endswith(b"\xff\xd9\r\n")
    asyncio.run(check())
