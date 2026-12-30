import type { CalibrationResponse, CaptureDevice, HealthResponse } from '../types/api';
import { cameraBackends, models, presets, smoothingPresets, workerStates } from '../types/tracking.ts';
import type { LivePose, Metrics, TrackingConfig, TrackingStatus } from '../types/tracking';

type Check = (value: unknown) => boolean;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const integer = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v) && v >= 0;
const bool = (v: unknown) => typeof v === 'boolean';
const str = (v: unknown) => typeof v === 'string';
const oneOf = (values: readonly unknown[]): Check => (v) => values.includes(v);
const optional = (check: Check): Check => (v) => v === undefined || check(v);
const nullable = (check: Check): Check => (v) => v === null || check(v);
const shape = (fields: Record<string, Check>): Check => {
  const entries = Object.entries(fields);
  return (v) => object(v) && entries.every(([key, check]) => check(v[key]));
};
const list = (check: Check, max: number): Check => (v) => Array.isArray(v) && v.length <= max && v.every(check);
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const date: Check = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));
const score: Check = (v) => finite(v) && v >= 0 && v <= 1;
const xyz = nullable((v) => Array.isArray(v) && v.length === 3 && v.every(finite));
const pair: Check = (v) => Array.isArray(v) && v.length === 2 && v.every(finite);
const tracking = oneOf(['tracked', 'low_confidence', 'no_person', 'stale']);
export const isMetrics = (v: unknown): v is Metrics => object(v) && Object.keys(v).length <= 100 && Object.values(v).every(nullable(finite));

const capabilities = shape({
  webcam: bool, video_upload: bool, pose_landmarker: bool, hand_landmarker: bool, face_landmarker: bool,
  camera_discovery: optional(bool), canonical_skeleton: optional(bool), stabilized_skeleton: optional(bool),
  tracking_config: optional(bool), live_metrics: optional(bool), calibration: optional(bool), recordings: optional(bool), settings: optional(bool),
  exporters: shape({ json: bool, csv: bool, bvh: bool, glb: bool, fbx: bool }),
});
const engine = shape({
  available: bool, streaming_ready: bool, worker_state: oneOf(workerStates),
  models: shape({ lite: bool, full: bool, heavy: bool, hands: bool }),
  transports: list(str, 10), pose_versions: list(integer, 10), features: list(str, 30),
});
const health = shape({ status: oneOf(['ok', 'degraded']), version: str, capabilities, engine: optional(engine) });
export const isHealth = (v: unknown): v is HealthResponse => health(v);
export const supportsLive = (v: HealthResponse | null) => Boolean(v?.engine?.available && v.engine.pose_versions.includes(2) &&
  v.engine.transports.includes('websocket') && v.engine.transports.includes('mjpeg'));
export const canStartTracking = (v: HealthResponse | null, status: TrackingStatus | null) =>
  supportsLive(v) && v?.capabilities.webcam === true && v.capabilities.pose_landmarker === true &&
  (v.engine?.streaming_ready === true ||
    (v.engine?.worker_state === 'ERROR' && status?.state === 'ERROR' && status.error?.code !== 'CAMERA_RELEASE_FAILED'));
export const isCameras = (v: unknown): v is CaptureDevice[] => list(shape({
  id: (id) => typeof id === 'string' && /^(?:[0-9]|1[0-5])$/.test(id), label: str,
}), 16)(v);

const config = shape({
  camera_index: integer, camera_backend: oneOf(cameraBackends), preset: oneOf(presets),
  width: nullable(integer), height: nullable(integer), target_fps: nullable(integer), pose_model: nullable(oneOf(models)),
  hands: bool, hand_every: nullable(integer), adaptive: bool, adaptive_target_fps: integer,
  smoothing: oneOf(smoothingPresets), bone_stabilization: bool, auto_calibrate: bool,
  detection_confidence: score, presence_confidence: score, tracking_confidence: score, landmark_confidence: score,
  preview: shape({ max_width: integer, max_height: integer, jpeg_quality: integer, fps: integer, mirror: bool, body_overlay: bool, hand_overlay: bool }),
});
export const isTrackingConfig = (v: unknown): v is TrackingConfig => config(v);
const camera = shape({
  index: integer, backend: oneOf(cameraBackends), requested_width: integer, requested_height: integer,
  actual_width: nullable(integer), actual_height: nullable(integer),
});
const calibration = shape({
  calibrated: bool, timestamp: nullable(date), seq: nullable(integer),
  measurements: optional(nullable(shape({ shoulder_width_m: finite, hip_width_m: finite, torso_length_m: finite, arm_lengths_m: pair, leg_lengths_m: pair }))),
});
const status = shape({ state: oneOf(workerStates), session_id: nullable(uuid), frame_count: integer, metrics: isMetrics });
const session = shape({
  session_id: uuid, started_at: date, revision: integer, reset_pending: bool,
  configuration: config, camera, active_pose_model: oneOf(models), calibration,
  tracking_status: nullable(tracking), error: nullable(shape({ code: str, message: str })),
});
export const isTrackingStatus = (v: unknown): v is TrackingStatus => status(v) && object(v) &&
  (v.session_id === null ? v.state === 'IDLE' : session(v));
const accepted = shape({ calibrated: bool, timestamp: date, visible_joints: integer, message: optional(str) });
export const isCalibration = (v: unknown): v is CalibrationResponse => accepted(v);

const pointId = (max: number): Check => (v) => integer(v) && v < max;
const joints = (max: number, raw = false): Check => {
  const fields = raw ? {} : { valid: bool, canonical: xyz, stabilized: optional(xyz),
    visibility: optional(nullable(score)), presence: optional(nullable(score)), confidence: optional(nullable(score)) };
  const joint = shape({ id: pointId(max), world: xyz, image: xyz, ...fields } as Record<string, Check>);
  return (v) => {
    if (!Array.isArray(v) || v.length > max) return false;
    const seen = new Set<number>();
    for (const p of v) {
      if (!joint(p) || seen.has(p.id)) return false;
      seen.add(p.id);
    }
    return true;
  };
};
const bones = (max: number) => {
  const isId = pointId(max);
  const endpoint: Check = (v) => isId(v) || (max === 33 && (v === 'hips' || v === 'shoulders'));
  return list(shape({ parent: endpoint, child: endpoint, direction: xyz, length_m: nullable(finite) }), 128);
};
const hand = (wrist: number) => nullable(shape({
  seq: integer, t_ms: integer, body_wrist_id: oneOf([wrist]), model_handedness: nullable(str),
  handedness_score: nullable(score), landmarks: joints(21), bones: bones(21), angles_deg: isMetrics,
}));
const pose = shape({
  type: oneOf(['pose']), schema_version: oneOf([2]), source: oneOf(['live']), session_id: uuid,
  coordinate_system: oneOf(['RH_Y_UP_HIP_RELATIVE']), seq: integer, frame_id: integer, t_ms: integer,
  tracking, body: joints(33), hands: shape({ left: hand(15), right: hand(16) }), bones: bones(33),
  angles_deg: isMetrics, metrics: isMetrics, calibration: shape({ calibrated: bool }),
  smoothing: shape({ enabled: bool, preset: oneOf(smoothingPresets), bone_stabilization: bool }),
  raw: optional(shape({ body: joints(33, true), hands: shape({ left: nullable(joints(21, true)), right: nullable(joints(21, true)) }) })),
});
export const isLivePose = (v: unknown): v is LivePose => {
  if (!pose(v)) return false;
  const p = v as LivePose;
  return p.frame_id === p.seq && [p.hands.left, p.hands.right].every((h) => !h || (h.seq === p.seq && h.t_ms === p.t_ms));
};
export type StreamMessage = LivePose | { type: 'status'; session_id: string; state: 'starting' | 'tracked' | 'low_confidence' | 'no_person' | 'stale' | 'stopped' }
  | { type: 'error'; session_id?: string; code: string; message: string };
const statusPacket = shape({ type: oneOf(['status']), session_id: uuid, state: oneOf(['starting', 'tracked', 'low_confidence', 'no_person', 'stale', 'stopped']) });
const errorPacket = shape({ type: oneOf(['error']), session_id: optional(uuid), code: str, message: str });
export function parseTrackingMessage(data: unknown): StreamMessage | null {
  if (typeof data !== 'string' || data.length > 256_000) return null;
  try {
    const parsed: unknown = JSON.parse(data);
    return isLivePose(parsed) || statusPacket(parsed) || errorPacket(parsed) ? parsed as StreamMessage : null;
  } catch {
    return null;
  }
}
