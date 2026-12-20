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
