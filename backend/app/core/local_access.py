from ipaddress import ip_address
from urllib.parse import urlsplit

from starlette.requests import HTTPConnection

from ..services.tracking_worker import TrackingError


def require_local(connection: HTTPConnection) -> None:
    host = connection.headers.get("host", "")
    try:
        hostname = urlsplit(f"//{host}").hostname
        local_peer = connection.client is not None and ip_address(connection.client.host).is_loopback
    except ValueError:
        local_peer = False
        hostname = None
    if not local_peer or hostname not in ("localhost", "127.0.0.1", "::1"):
        raise TrackingError(403, "LOCAL_ACCESS_ONLY", "Tracking requires a loopback client and Host header.")

    allowed = (*connection.app.state.origins, f"http://{host}")
    origin = connection.headers.get("origin")
    if origin is None:
        referrer = connection.headers.get("referer")
        if referrer is not None:
            try:
                source = urlsplit(referrer)
                origin = f"{source.scheme}://{source.netloc}"
            except ValueError:
                origin = "invalid"
        elif connection.headers.get("sec-fetch-site") in ("cross-site", "same-site"):
            origin = "unverified"
    if origin is not None and origin not in allowed:
        raise TrackingError(403, "ORIGIN_FORBIDDEN", "The requesting origin is outside the tracking allowlist.")
