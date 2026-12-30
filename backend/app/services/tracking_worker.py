import logging
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import dataclass, field
from datetime import UTC, datetime
from threading import Event, RLock, Thread
from time import perf_counter
from typing import Literal
from uuid import UUID, uuid4

from backend.engine.calibration import NeutralCalibration, calibrate
from backend.engine.capture import CAMERA_BACKENDS, CameraError, CameraShutdownError, LatestFrames, open_latest_camera
from backend.engine.metrics import RunMetrics
from backend.engine.presets import DEFAULT_HAND_MODEL, PRESETS, pose_model_path
from backend.engine.skeleton import SkeletonFrame, reconstruct
from backend.engine.stabilization import Stabilizer
from backend.engine.tracking import track_frames

from ..schemas.tracking import RUNTIME_FIELDS, TrackingConfig
from .broadcast import Broadcast, Packet
from .encoding import encode_pose, encode_preview

type State = Literal["IDLE", "STARTING", "RUNNING", "STOPPING", "ERROR"]
LOG = logging.getLogger(__name__)


class TrackingError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        super().__init__(message)
        self.status, self.code, self.details = status, code, details


def available_models() -> dict[str, bool]:
    return {**{name: pose_model_path(name).is_file() for name in ("lite", "full", "heavy")},
            "hands": DEFAULT_HAND_MODEL.is_file()}


def _now() -> str:
    return datetime.now(UTC).isoformat()


@dataclass(slots=True)
class Session:
    id: str
    config: TrackingConfig
    started_at: str = field(default_factory=_now)
    clock: float = field(default_factory=perf_counter)
    stop: Event = field(default_factory=Event)
    source: LatestFrames | None = None
    revision: int = 0
    reset_epoch: int = 0
    applied_reset: int = 0
    raw: SkeletonFrame | None = None
    raw_seen: float = 0
    calibration: NeutralCalibration | None = None
    calibrated_at: str | None = None
    calibration_joints: int = 0
    actual_width: int | None = None
    actual_height: int | None = None
    metrics: dict = field(default_factory=dict)
    ended: float | None = None
    jpeg_ms: float | None = None
    preview_age_ms: float | None = None
    preview_errors: int = 0

    @property
    def model(self) -> str:
        return self.config.pose_model or PRESETS[self.config.preset].pose_model


class TrackingWorker:
    def __init__(self, hub: Broadcast, camera_indices: tuple[int, ...]):
        self.hub = hub
        self.camera_indices = camera_indices
        self._lock = RLock()
        self._session: Session | None = None
        self._thread: Thread | None = None
        self._state: State = "IDLE"
        self._error: dict | None = None
        self._closing = self._quarantined = False

    def _check_session(self, session_id: UUID | str | None, *, active: bool = True) -> Session:
        session = self._session
        if session_id is not None and (session is None or str(session_id) != session.id):
            raise TrackingError(404, "SESSION_NOT_FOUND", "Tracking session was not found.")
        if session is None or (active and self._state not in ("STARTING", "RUNNING")):
            raise TrackingError(409, "NO_ACTIVE_SESSION", "Start a tracking session first.")
        return session

    def _tracking(self, session: Session) -> str | None:
        if self._state != "RUNNING":
            return None
        return session.raw.tracking if session.raw is not None and perf_counter() - session.raw_seen <= 1.5 else "stale"

    def status(self) -> dict:
        with self._lock:
            s = self._session
            if s is None:
                return {"state": self._state, "session_id": None, "frame_count": 0, "metrics": {}}
            return {
                "state": self._state, "session_id": s.id, "started_at": s.started_at,
                "configuration": s.config.model_dump(), "camera": {
                    "index": s.config.camera_index, "backend": s.config.camera_backend,
                    "requested_width": s.config.width or PRESETS[s.config.preset].width,
                    "requested_height": s.config.height or PRESETS[s.config.preset].height,
                    "actual_width": s.actual_width, "actual_height": s.actual_height,
                }, "active_pose_model": s.model, "frame_count": s.metrics.get("frame_count", 0),
                "tracking_status": self._tracking(s),
                "calibration": {"calibrated": s.calibration is not None, "timestamp": s.calibrated_at,
                                "seq": s.calibration.seq if s.calibration is not None else None,
                                "measurements": ({
                                    "shoulder_width_m": s.calibration.shoulder_width_m,
                                    "hip_width_m": s.calibration.hip_width_m,
                                    "torso_length_m": s.calibration.torso_length_m,
                                    "arm_lengths_m": s.calibration.arm_lengths_m,
                                    "leg_lengths_m": s.calibration.leg_lengths_m,
                                } if s.calibration is not None else None)},
                "reset_pending": s.reset_epoch != s.applied_reset, "revision": s.revision,
                "error": self._error, "metrics": self._metrics(s),
            }

    def _metrics(self, session: Session) -> dict:
        ws, preview, sent, size = self.hub.counts(session.id)
        queue_depth, replacements, delivery_age = self.hub.queue_metrics(session.id)
        capture_depth, expired = session.source.queue_metrics() if isinstance(session.source, LatestFrames) else (0, 0)
        elapsed = max((session.ended or perf_counter()) - session.clock, .001)
        return {**session.metrics, "websocket_clients": ws, "preview_clients": preview,
                "capture_queue_depth": capture_depth, "expired_camera_frames": expired,
                "stream_queue_depth": queue_depth, "stream_replacements": replacements,
                "pose_delivery_age_ms": delivery_age,
                "jpeg_ms": session.jpeg_ms, "preview_age_ms": session.preview_age_ms, "preview_encoding_errors": session.preview_errors,
                "ws_frames_sent": sent, "ws_frames_per_second": round(sent / elapsed, 2),
                "ws_bytes_per_second": round(size / elapsed, 2)}

    def start(self, config: TrackingConfig, requested_id: UUID | None = None) -> dict:
        with self._lock:
            if self._closing or self._quarantined:
                raise TrackingError(503, "WORKER_UNAVAILABLE", "Restart the backend before opening the camera.")
            if requested_id is not None and self._session is not None and self._session.id == str(requested_id):
                if self._session.config != config:
                    raise TrackingError(409, "SESSION_CONFIG_CONFLICT", "This session already has different settings.")
                return self.status()
            if requested_id is None and self._state in ("STARTING", "RUNNING") and self._session.config == config:
                return self.status()
            if self._thread is not None and self._thread.is_alive():
                raise TrackingError(409, "CAMERA_BUSY", "Stop the active session and wait for camera release.")
            if config.camera_index not in self.camera_indices:
                raise TrackingError(422, "CAMERA_NOT_CONFIGURED", "Select a configured local camera index.")
            session = Session(str(requested_id or uuid4()), config)
            models = available_models()
            if not models[session.model] or (config.hands and not models["hands"]):
                raise TrackingError(503, "MODEL_UNAVAILABLE", "Install the requested local model files.",
                                    {"pose_model": session.model, "hands": config.hands})
            self._session, self._state, self._error = session, "STARTING", None
            self.hub.start_counting(session.id)
            self._thread = Thread(target=self._run, args=(session,), name="motionforge-tracker", daemon=True)
            try:
                self._thread.start()
            except RuntimeError as exc:
                self._state = "ERROR"
                self._error = {"code": "WORKER_START_FAILED", "message": "Could not start the tracking thread."}
                session.ended = perf_counter()
                raise TrackingError(503, self._error["code"], self._error["message"]) from exc
            return self.status()

    def stop(self, session_id: UUID | str | None = None) -> dict:
        with self._lock:
            if self._session is None and session_id is None:
                return self.status()
            s = self._check_session(session_id, active=False)
            if self._state not in ("STARTING", "RUNNING"):
                return self.status()
            self._state = "STOPPING"
            s.stop.set()
            s.raw = None
            s.revision += 1
            if s.source is not None:
                s.source.close(discard=True)
            self.hub.wake(s.id, s.revision)
            return self.status()

    def patch(self, settings: TrackingConfig, session_id: UUID | None = None) -> dict:
        updates = settings.model_dump(exclude_unset=True)
        restart = sorted(updates.keys() - RUNTIME_FIELDS)
        if restart:
            raise TrackingError(409, "RESTART_REQUIRED", "Stop and start a session to change these settings.",
                                {"fields": restart})
        with self._lock:
            s = self._check_session(session_id)
            current = s.config.model_dump()
            if "preview" in updates:
                updates["preview"] = {**current["preview"], **updates["preview"]}
            updated = TrackingConfig.model_validate({**current, **updates})
            if updated != s.config:
                s.config = updated
                s.revision += 1
                self.hub.wake(s.id, s.revision)
            return self.status()

    def calibrate(self, session_id: UUID | None) -> dict:
        with self._lock:
            s = self._check_session(session_id)
            raw, revision = s.raw, s.revision
            if raw is None or perf_counter() - s.raw_seen > 1:
                raise TrackingError(409, "FRAME_UNAVAILABLE", "Wait for a current tracking frame.")
        try:
            result = calibrate(raw)
        except ValueError as exc:
            raise TrackingError(409, "CALIBRATION_REJECTED", str(exc)) from exc
        with self._lock:
            if self._session is not s or s.revision != revision or self._state != "RUNNING":
                raise TrackingError(409, "SESSION_CHANGED", "The session changed during calibration. Try again.")
            self._set_calibration(s, raw, result)
            s.revision += 1
            self.hub.wake(s.id, s.revision)
            return {"calibrated": True, "timestamp": s.calibrated_at, "visible_joints": s.calibration_joints,
                    "seq": raw.seq}

    @staticmethod
    def _set_calibration(s: Session, raw: SkeletonFrame, result: NeutralCalibration) -> None:
        s.calibration, s.calibrated_at = result, _now()
        s.calibration_joints = sum(joint.valid for joint in raw.body)

    def reset(self, session_id: UUID | None) -> dict:
        with self._lock:
            s = self._check_session(session_id)
            if s.applied_reset == s.reset_epoch:
                s.reset_epoch += 1
                s.revision += 1
                s.raw = s.calibration = s.calibrated_at = None
                self.hub.wake(s.id, s.revision)
            return self.status()

    def active_stream(self, session_id: UUID) -> None:
        with self._lock:
            self._check_session(session_id)

    def stream_state(self, session_id: str) -> tuple[State, int, str | None, dict | None]:
        with self._lock:
            s = self._session
            if s is None or s.id != session_id:
                return "IDLE", -1, None, None
            return self._state, s.revision, self._tracking(s), self._error

    def shutdown(self) -> None:
        with self._lock:
            self._closing = True
            self.stop()
            thread = self._thread
        if thread is not None:
            thread.join(timeout=12)
            if thread.is_alive():
                LOG.error("Tracking worker shutdown exceeded its deadline.")

    def _run(self, s: Session) -> None:
        error = None
        staged = s.config
        preset = PRESETS[staged.preset]
        stats = RunMetrics()
        encode_ms = None
        last_preview = float("-inf")
        preview_job = None
        last_seq = last_ms = -1

        def queue_preview(frame, pose=None):
            nonlocal last_preview, preview_job
            if "preview" not in self.hub.streams(s.id):
                return
            with self._lock:
                cfg = s.config
                # Clean JPEGs follow capture, while overlays stay paired with their inference frame.
                overlays = cfg.preview.body_overlay or cfg.preview.hand_overlay
                now = perf_counter()
                if (overlays != (pose is not None) or s.stop.is_set() or self._state != "RUNNING"
                        or now - last_preview < 1 / cfg.preview.fps
                        or (preview_job is not None and not preview_job.done())):
                    return
                last_preview = now
                preview_job = preview_encoder.submit(self._encode_preview, s, s.revision, frame, pose, cfg)

        try:
            with ThreadPoolExecutor(max_workers=1, thread_name_prefix="motionforge-jpeg") as preview_encoder, open_latest_camera(
                staged.camera_index, staged.width or preset.width, staged.height or preset.height,
                backend=CAMERA_BACKENDS[staged.camera_backend], target_fps=staged.target_fps, on_frame=queue_preview,
            ) as frames:
                with self._lock:
                    s.source = frames
                    if s.stop.is_set():
                        frames.close(discard=True)
                while not s.stop.is_set():
                    with self._lock:
                        epoch = s.reset_epoch
                        stabilizer = Stabilizer(s.config.smoothing, bones=s.config.bone_stabilization,
                                                hand_recovery_ms=220 if staged.preset == "performance" else 0)
                    with closing(track_frames(
                        frames, live=True, model=pose_model_path(s.model), hand_model=DEFAULT_HAND_MODEL if staged.hands else None,
                        hand_every=staged.hand_every or preset.hand_every, body_size=preset.body_size, hand_size=preset.hand_size,
                        adaptive_target=staged.adaptive_target_fps if staged.adaptive else None,
                        detection_confidence=staged.detection_confidence, presence_confidence=staged.presence_confidence,
                        tracking_confidence=staged.tracking_confidence, landmark_confidence=staged.landmark_confidence,
                        adaptive_body_floor=576 if staged.preset == "performance" else None,
                    )) as poses:
                        for frame, pose in poses:
                            with self._lock:
                                if s.stop.is_set() or s.reset_epoch != epoch:
                                    break
                                cfg, revision, reference = s.config, s.revision, s.calibration
                            if ((frame.seq, frame.t_ms) != (pose.seq, pose.t_ms)
                                    or frame.seq <= last_seq or frame.t_ms <= last_ms):
                                raise RuntimeError("The tracking engine returned an out-of-order or unsynchronized frame.")
                            last_seq, last_ms = frame.seq, frame.t_ms
                            raw = reconstruct(pose, cfg.landmark_confidence)
                            auto = None
                            if cfg.auto_calibrate and reference is None and raw.tracking == "tracked":
                                try:
                                    auto = calibrate(raw)
                                except ValueError:
                                    pass
                            if stabilizer.preset != cfg.smoothing:
                                stabilizer.set_preset(cfg.smoothing)
                            stabilizer.bones, stabilizer.calibration = cfg.bone_stabilization, auto or reference
                            motion = stabilizer.apply(raw)
                            now = perf_counter()
                            stats.add(frame, pose, raw, motion=motion)
                            metrics = self._sample(stats, frame, pose, motion, now, encode_ms, s.jpeg_ms, s.preview_age_ms)
                            streams = self.hub.streams(s.id)
                            packets = {}
                            if streams - {"preview"}:
                                tick = perf_counter()
                                packets.update(encode_pose(streams, s.id, motion, stabilizer.calibration is not None, metrics))
                                encode_ms = metrics["serialization_ms"] = (perf_counter() - tick) * 1000
                            with self._lock:
                                if s.stop.is_set() or s.reset_epoch != epoch:
                                    break
                                if s.revision != revision:
                                    continue
                                self._state = "RUNNING"
                                s.applied_reset = epoch
                                s.actual_height, s.actual_width = frame.bgr.shape[:2]
                                s.raw, s.raw_seen, s.metrics = raw, frame.captured_at or now, metrics
                                if auto is not None:
                                    self._set_calibration(s, raw, auto)
                                self.hub.publish({kind: Packet(s.id, revision, frame.seq, frame.t_ms, data, frame.captured_at)
                                                  for kind, data in packets.items()})
                                if "preview" in streams:
                                    queue_preview(frame, pose)
                    with self._lock:
                        if not s.stop.is_set() and s.reset_epoch == epoch:
                            raise CameraError("Camera stream ended unexpectedly.")
        except CameraShutdownError:
            with self._lock:
                self._quarantined = True
            error = {"code": "CAMERA_RELEASE_FAILED", "message": "Camera release timed out. Restart the backend."}
        except CameraError as exc:
            if not s.stop.is_set():
                error = {"code": "CAMERA_UNAVAILABLE", "message": str(exc)}
        except Exception as exc:
            if not s.stop.is_set():
                LOG.warning("Tracking worker failed (%s).", type(exc).__name__)
                error = {"code": "TRACKING_FAILED", "message": "Tracking stopped unexpectedly. Verify the camera and model files."}
        finally:
            with self._lock:
                s.source = s.raw = None
                s.ended = perf_counter()
                s.revision += 1
                self._state, self._error = ("ERROR" if error else "IDLE"), error
                self.hub.wake(s.id, s.revision)

    @staticmethod
    def _sample(stats, frame, pose, motion, now, encode_ms, jpeg_ms, preview_age) -> dict:
        confidence = [min(p.visibility, p.presence) for p in pose.landmarks
                      if p.visibility is not None and p.presence is not None]
        return {
            "frame_count": stats.count, "seq": frame.seq, "t_ms": frame.t_ms, "capture_fps": stats.capture_fps,
            "processed_fps": stats.processed_fps, "dropped_frames": stats.dropped, "cpu_percent": stats.cpu_percent,
            "body_detected_frames": stats.tracked, "hand_detected_frames": stats.hand_frames,
            "two_hands_detected_frames": stats.two_hands,
            "camera_read_ms": frame.acquisition_ms, "body_inference_ms": pose.metrics.inference_ms,
            "hand_inference_ms": pose.metrics.hand_ms, "hand_every": pose.metrics.hand_every,
            "body_input_edge_px": pose.metrics.body_input_edge,
            "tracking_confidence_avg": sum(confidence) / len(confidence) if confidence else None,
            "reconstruction_ms": motion.raw.reconstruction_ms, "smoothing_ms": motion.filter_ms,
            "bone_ms": motion.bone_ms, "serialization_ms": encode_ms, "jpeg_ms": jpeg_ms, "preview_age_ms": preview_age,
            "capture_to_skeleton_ms": (now - frame.captured_at) * 1000 if frame.captured_at is not None else None,
        }

    def _encode_preview(self, s, revision, frame, pose, cfg):
        start = perf_counter()
        try:
            encoded = encode_preview(frame, pose, cfg.preview, cfg.landmark_confidence)
        except Exception as exc:
            with self._lock:
                if not s.preview_errors:
                    LOG.warning("Preview encoding failed (%s).", type(exc).__name__)
                s.preview_errors += 1
            return
        now = perf_counter()
        packet = Packet(s.id, revision, frame.seq, frame.t_ms, encoded, frame.captured_at)
        with self._lock:
            if s.stop.is_set() or revision != s.revision or not packet.fresh():
                return
            s.jpeg_ms = (now - start) * 1000
            s.preview_age_ms = (now - frame.captured_at) * 1000 if frame.captured_at is not None else None
            self.hub.publish({"preview": packet})
