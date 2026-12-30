import asyncio
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from threading import Lock
from time import perf_counter
from typing import Literal

type Stream = Literal["pose1", "pose2", "pose2_raw", "pose2_compact", "preview"]
MAX_CLIENTS = 8


class ClientLimit(Exception):
    pass


@dataclass(frozen=True, slots=True)
class Packet:
    session_id: str
    revision: int
    seq: int
    t_ms: int
    data: str | bytes | None
    captured_at: float | None = None

    def fresh(self) -> bool:
        return self.captured_at is None or perf_counter() - self.captured_at < .5


class Broadcast:
    """One coalesced thread-to-loop handoff and one waiting packet per client."""

    def __init__(self, loop: asyncio.AbstractEventLoop):
        self._loop = loop
        self._lock = Lock()
        self._clients: dict[asyncio.Queue[Packet], tuple[str, Stream]] = {}
        self._pending: dict[Stream, Packet] = {}
        self._scheduled = False
        self._delivery_session = None
        self._sent = self._bytes = 0
        self._replacements = 0
        self._delivery_age_ms = None

    @contextmanager
    def subscribe(self, session_id: str, stream: Stream) -> Iterator[asyncio.Queue[Packet]]:
        queue: asyncio.Queue[Packet] = asyncio.Queue(maxsize=1)
        with self._lock:
            if len(self._clients) >= MAX_CLIENTS:
                raise ClientLimit
            self._clients[queue] = session_id, stream
        try:
            yield queue
        finally:
            with self._lock:
                del self._clients[queue]

    def streams(self, session_id: str) -> set[Stream]:
        with self._lock:
            return {stream for sid, stream in self._clients.values() if sid == session_id}

    def publish(self, packets: dict[Stream, Packet]) -> None:
        if not packets:
            return
        with self._lock:
            self._replacements += sum(key in self._pending and packet.session_id == self._delivery_session
                                      for key, packet in packets.items())
            self._pending.update(packets)
            if not self._scheduled:
                self._scheduled = True
                self._loop.call_soon_threadsafe(self._deliver)

    def wake(self, session_id: str, revision: int) -> None:
        self.publish({stream: Packet(session_id, revision, -1, -1, None) for stream in self.streams(session_id)})

    def _deliver(self) -> None:
        with self._lock:
            pending, self._pending = self._pending, {}
            clients = tuple(self._clients.items())
            self._scheduled = False
        for queue, (session_id, stream) in clients:
            packet = pending.get(stream)
            if packet is not None and packet.session_id == session_id:
                if queue.full():
                    queue.get_nowait()
                    with self._lock:
                        if packet.session_id == self._delivery_session:
                            self._replacements += 1
                queue.put_nowait(packet)

    def start_counting(self, session_id: str) -> None:
        with self._lock:
            self._delivery_session = session_id
            self._sent = self._bytes = 0
            self._replacements = 0
            self._delivery_age_ms = None

    def queue_metrics(self, session_id: str) -> tuple[int, int, float | None]:
        with self._lock:
            return (max((q.qsize() for q, (sid, _) in self._clients.items() if sid == session_id), default=0),
                    self._replacements if session_id == self._delivery_session else 0,
                    self._delivery_age_ms if session_id == self._delivery_session else None)

    def sent_pose(self, packet: Packet) -> None:
        with self._lock:
            if self._delivery_session == packet.session_id and isinstance(packet.data, str):
                self._sent += 1
                # Pose JSON is ASCII (json.dumps uses ensure_ascii by default).
                self._bytes += len(packet.data)
                if packet.captured_at is not None:
                    self._delivery_age_ms = (perf_counter() - packet.captured_at) * 1000

    def counts(self, session_id: str) -> tuple[int, int, int, int]:
        with self._lock:
            streams = [stream for sid, stream in self._clients.values() if sid == session_id]
            preview = streams.count("preview")
            sent, size = (self._sent, self._bytes) if self._delivery_session == session_id else (0, 0)
            return len(streams) - preview, preview, sent, size
