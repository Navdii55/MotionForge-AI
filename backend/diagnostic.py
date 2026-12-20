"""Exercise Phase 4 against a running loopback API without opening a camera directly."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from statistics import median
from threading import Event
from time import monotonic, sleep
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener

from websockets.sync.client import connect


HTTP = build_opener(ProxyHandler({}))


def request(base, path, method="GET", body=None):
    payload = json.dumps(body).encode() if body is not None else None
    req = Request(base + path, data=payload, method=method, headers={"Content-Type": "application/json"})
    with HTTP.open(req, timeout=12) as response:
        return json.load(response)


def wait_status(base, wanted, count=0):
    deadline = monotonic() + 35
    while monotonic() < deadline:
        status = request(base, "/api/tracking/status")
        if status["state"] == "ERROR":
            raise RuntimeError(f"Tracking error: {status['error']}")
        if status["state"] == wanted and status.get("frame_count", 0) >= count:
            return status
        sleep(.15)
    raise RuntimeError(f"Timed out waiting for {wanted} and {count} frames.")


def poses(base, session, stop):
    url = "ws" + base[4:] + f"/ws/pose?session_id={session}&version=2&raw=true"
    count = body = left = right = canonical = stabilized = 0
    last = -1
    with connect(url, proxy=None, max_queue=1, open_timeout=10, close_timeout=2) as socket:
        while not stop.is_set():
            try:
                packet = json.loads(socket.recv(timeout=5))
            except TimeoutError:
                continue
            if packet["type"] == "error":
                raise RuntimeError(f"WebSocket error: {packet['code']}: {packet['message']}")
            if packet["type"] == "status" and packet["state"] == "stopped":
                break
            if packet["type"] != "pose":
                continue
            if packet["session_id"] != session or packet["seq"] <= last:
                raise RuntimeError("Received an out-of-order or mismatched pose frame.")
            last = packet["seq"]
            count += 1
            body = max(body, len(packet["body"]))
            left = max(left, len((packet["hands"]["left"] or {}).get("landmarks", [])))
            right = max(right, len((packet["hands"]["right"] or {}).get("landmarks", [])))
            canonical = max(canonical, sum(joint["canonical"] is not None for joint in packet["body"]))
            stabilized = max(stabilized, sum(joint.get("stabilized") is not None for joint in packet["body"]))
    return {"pose_frames": count, "last_seq": last, "max_body": body, "max_left": left, "max_right": right,
            "max_canonical": canonical, "max_stabilized": stabilized}


def preview(base, session, stop):
    count, last = 0, -1
    with HTTP.open(base + f"/api/capture/{session}/preview", timeout=10) as response:
        while not stop.is_set():
            boundary = response.readline(512)
            if not boundary or boundary == b"--frame--\r\n":
                break
            if boundary != b"--frame\r\n":
                raise RuntimeError("Invalid MJPEG boundary.")
            headers = {}
            for _ in range(8):
                line = response.readline(512)
                if line == b"\r\n":
                    break
                key, value = line.decode("ascii").split(":", 1)
                headers[key.lower()] = value.strip()
            length = int(headers["content-length"])
            if not 2 <= length <= 4_000_000:
                raise RuntimeError("Invalid MJPEG content length.")
            jpg = response.read(length)
            seq = int(headers["x-frame-id"])
            if not jpg.startswith(b"\xff\xd8") or not jpg.endswith(b"\xff\xd9") or seq <= last:
                raise RuntimeError("Invalid or out-of-order JPEG data.")
            last = seq
            count += 1
            if response.read(2) != b"\r\n":
                raise RuntimeError("Invalid MJPEG frame separator.")
    return {"jpeg_frames": count, "last_seq": last}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--camera", type=int, default=0)
    parser.add_argument("--camera-backend", choices=("auto", "dshow", "msmf"), default="auto")
    parser.add_argument("--preset", choices=("performance", "balanced", "quality"), default="performance")
    parser.add_argument("--hands", action="store_true")
    parser.add_argument("--websockets", type=int, default=1)
    parser.add_argument("--previews", type=int, default=1)
    parser.add_argument("--frames", type=int, default=60)
    parser.add_argument("--benchmark", action="store_true", help="Skip configuration, reset, and reopen checks during timing")
    args = parser.parse_args()
    base = args.base.rstrip("/")
    url = urlsplit(base)
    if url.scheme != "http" or url.hostname not in ("localhost", "127.0.0.1", "::1") or url.path or url.query or url.username:
        parser.error("--base must be an HTTP loopback origin")
    if min(args.websockets, args.previews) < 0 or args.websockets + args.previews > 8 or not 1 <= args.frames <= 300:
        parser.error("Use zero to eight total clients and 1 to 300 measured frames")

    opened = request(base, "/api/health")
    print("Health", json.dumps(opened["engine"]))
    print("Configured cameras", request(base, "/api/cameras"))
    cfg = {"camera_index": args.camera, "camera_backend": args.camera_backend, "preset": args.preset, "hands": args.hands,
           "preview": {"body_overlay": True, "hand_overlay": args.hands}}
    session = request(base, "/api/tracking/start", "POST", cfg)["session_id"]
    stop_event = Event()
    jobs = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        try:
            jobs.extend(pool.submit(poses, base, session, stop_event) for _ in range(args.websockets))
            jobs.extend(pool.submit(preview, base, session, stop_event) for _ in range(args.previews))
            active = wait_status(base, "RUNNING", 10)
            if not args.benchmark:
                print("Runtime smoothing", request(base, "/api/tracking/config", "PATCH", {"smoothing": "responsive"})["configuration"]["smoothing"])
                try:
                    print("Calibration", request(base, "/api/tracking/calibrate", "POST", {"session_id": session}))
                except HTTPError as exc:
                    if exc.code != 409:
                        raise
                    print("Calibration rejected", json.load(exc))
            started = monotonic()
            initial = request(base, "/api/tracking/metrics")
            samples = []
            while True:
                current = request(base, "/api/tracking/metrics")
                samples.append(current)
                if current.get("frame_count", 0) - initial.get("frame_count", 0) >= args.frames:
                    break
                if monotonic() - started >= 60:
                    raise RuntimeError("Timed out waiting for measured tracking frames.")
                sleep(.16)
            elapsed = monotonic() - started
            metrics = {
                "measured_fps": round((current["frame_count"] - initial["frame_count"]) / elapsed, 2),
                "delivered_ws_fps": round((current["ws_frames_sent"] - initial["ws_frames_sent"]) / elapsed, 2),
                "dropped_frames": current["dropped_frames"] - initial.get("dropped_frames", 0),
                "camera": active["camera"], "ws_clients": current["websocket_clients"], "preview_clients": current["preview_clients"],
                "capture_fps": current["capture_fps"], "cpu_percent": current["cpu_percent"],
                "body_detected_frames": current.get("body_detected_frames", 0) - initial.get("body_detected_frames", 0),
                "two_hands_detected_frames": current.get("two_hands_detected_frames", 0) - initial.get("two_hands_detected_frames", 0),
            }
            for field in ("camera_read_ms", "body_inference_ms", "hand_inference_ms", "reconstruction_ms",
                          "smoothing_ms", "bone_ms", "serialization_ms", "jpeg_ms", "capture_to_skeleton_ms"):
                values = [sample[field] for sample in samples if sample.get(field) is not None]
                metrics[field] = round(median(values), 3) if values else None
            print("Metrics", json.dumps(metrics), flush=True)
            if not args.benchmark:
                print("Reset requested", request(base, "/api/tracking/reset", "POST", {"session_id": session})["reset_pending"])
                wait_status(base, "RUNNING", current["frame_count"] + 2)
        finally:
            stop_event.set()
            request(base, "/api/tracking/stop", "POST", {"session_id": session})
            print("Stopped", wait_status(base, "IDLE")["state"], flush=True)
    for job in jobs:
        print("Consumer", json.dumps(job.result()))
    if not args.benchmark:
        restarted = request(base, "/api/tracking/start", "POST", cfg)["session_id"]
        try:
            wait_status(base, "RUNNING", 1)
            if restarted == session:
                raise RuntimeError("The reopened camera did not receive a new session ID.")
            print("Camera reopened in a new session.")
        finally:
            request(base, "/api/tracking/stop", "POST", {"session_id": restarted})
            wait_status(base, "IDLE")


if __name__ == "__main__":
    main()
