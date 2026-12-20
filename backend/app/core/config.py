import os
import re


VERSION = "0.1.0"
DEFAULT_ORIGINS = (
    "http://localhost:3000,http://127.0.0.1:3000,"
    "http://localhost:5173,http://127.0.0.1:5173"
)


def get_cors_origins() -> list[str]:
    value = os.getenv("MOTIONFORGE_CORS_ORIGINS", DEFAULT_ORIGINS)
    origins = [origin.strip() for origin in value.split(",")]
    if any(
        not re.fullmatch(r"http://(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?", origin)
        for origin in origins
    ):
        raise ValueError("MOTIONFORGE_CORS_ORIGINS must contain comma-separated loopback HTTP origins.")
    return origins


def get_camera_indices() -> tuple[int, ...]:
    values = os.getenv("MOTIONFORGE_CAMERA_INDICES", "0").split(",")
    if not all(re.fullmatch(r"(?:[0-9]|1[0-5])", value.strip()) for value in values):
        raise ValueError("MOTIONFORGE_CAMERA_INDICES must list camera indices between 0 and 15.")
    return tuple(dict.fromkeys(int(value) for value in values))
