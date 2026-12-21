import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_health_reports_backend_availability():
    with TestClient(app) as scoped:
        response = scoped.get("/api/health")

    assert response.status_code == 200
    payload = response.json()
    engine = payload.pop("engine")
    assert engine["available"] and engine["worker_state"] == "IDLE"
    assert set(engine["models"]) == {"lite", "full", "heavy", "hands"}
    assert "reconstruction" in engine["features"] and engine["pose_versions"] == [1, 2]
    assert payload.pop("status") == ("ok" if engine["streaming_ready"] else "degraded")
    assert payload == {
        "version": "0.1.0",
        "capabilities": {
            "webcam": True,
            "camera_discovery": True,
            "video_upload": False,
            "pose_landmarker": any(engine["models"][key] for key in ("lite", "full", "heavy")),
            "hand_landmarker": engine["models"]["hands"],
            "face_landmarker": False,
            "calibration": True,
            "canonical_skeleton": True,
            "stabilized_skeleton": True,
            "tracking_config": True,
            "live_metrics": True,
            "recordings": False,
            "settings": False,
            "exporters": {"json": False, "csv": False, "bvh": False, "glb": False, "fbx": False},
        },
    }


@pytest.mark.parametrize("host", ["localhost", "127.0.0.1"])
@pytest.mark.parametrize("port", [3000, 5173])
def test_health_allows_local_frontend_preflight(host, port):
    origin = f"http://{host}:{port}"
    response = client.options(
        "/api/health",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin


def test_health_rejects_unlisted_origin():
    response = client.options(
        "/api/health",
        headers={"Origin": "https://example.com", "Access-Control-Request-Method": "GET"},
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_unavailable_route_returns_api_error():
    response = client.get("/api/recordings")

    assert response.status_code == 404
    assert response.json() == {"code": "HTTP_404", "message": "Not Found"}
