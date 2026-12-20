import { MEDIAPIPE_LANDMARKS } from '../data/skeletonTopology.ts';
import type { WsErrorMessage, WsPoseMessage, WsServerMessage, WsStatusMessage } from '@/src/types/api';
import type { BoneName, PoseLandmark, QuaternionTuple } from '@/src/types/motion';

const VALID_BONES = new Set<BoneName>([
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'left_shoulder',
  'left_upper_arm',
  'left_forearm',
  'left_hand',
  'right_shoulder',
  'right_upper_arm',
  'right_forearm',
  'right_hand',
  'left_thigh',
  'left_shin',
  'left_foot',
  'left_toe',
  'right_thigh',
  'right_shin',
  'right_foot',
  'right_toe',
]);

const VALID_POSE_TRACKING = new Set(['tracked', 'low_confidence', 'no_person', 'stale']);
const VALID_STATUS_STATES = new Set([
  'starting',
  'tracked',
  'low_confidence',
  'no_person',
  'stale',
  'stopped',
  'error',
]);

function isFiniteTuple3(val: unknown): val is [number, number, number] {
  return (
    Array.isArray(val) &&
    val.length === 3 &&
    typeof val[0] === 'number' &&
    Number.isFinite(val[0]) &&
    typeof val[1] === 'number' &&
    Number.isFinite(val[1]) &&
    typeof val[2] === 'number' &&
    Number.isFinite(val[2])
  );
}

function isFiniteTuple4(val: unknown): val is [number, number, number, number] {
  return (
    Array.isArray(val) &&
    val.length === 4 &&
    typeof val[0] === 'number' &&
    Number.isFinite(val[0]) &&
    typeof val[1] === 'number' &&
    Number.isFinite(val[1]) &&
    typeof val[2] === 'number' &&
    Number.isFinite(val[2]) &&
    typeof val[3] === 'number' &&
    Number.isFinite(val[3])
  );
}

export type ValidationResult =
  | { ok: true; message: WsServerMessage }
  | { ok: false; code: string; reason: string };

export function validateWsServerMessage(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'WS_INVALID_SCHEMA', reason: 'Packet is not a JSON object.' };
  }

  const obj = raw as Record<string, unknown>;
  const type = obj.type;

  if (type === 'status') {
    if (typeof obj.session_id !== 'string' || !obj.session_id) {
      return { ok: false, code: 'WS_INVALID_STATUS', reason: 'Status packet missing session_id.' };
    }
    if (typeof obj.state !== 'string' || !VALID_STATUS_STATES.has(obj.state)) {
      return { ok: false, code: 'WS_INVALID_STATUS', reason: 'Status packet has unknown state.' };
    }
    const msg: WsStatusMessage = {
      type: 'status',
      session_id: obj.session_id,
      state: obj.state as WsStatusMessage['state'],
      message: typeof obj.message === 'string' ? obj.message : undefined,
    };
    return { ok: true, message: msg };
  }

  if (type === 'error') {
    if (typeof obj.code !== 'string' || typeof obj.message !== 'string') {
      return { ok: false, code: 'WS_INVALID_ERROR', reason: 'Error packet missing code or message.' };
    }
    const msg: WsErrorMessage = {
      type: 'error',
      session_id: typeof obj.session_id === 'string' ? obj.session_id : undefined,
      code: obj.code,
      message: obj.message,
    };
    return { ok: true, message: msg };
  }

  if (type !== 'pose') {
    return { ok: false, code: 'WS_UNKNOWN_TYPE', reason: `Unsupported packet type: ${String(type)}` };
  }

  // Validate pose packet strictly against BACKEND_SCHEMA.md
  if (obj.schema_version !== 1) {
    return { ok: false, code: 'WS_UNSUPPORTED_SCHEMA', reason: 'Unsupported pose schema_version.' };
  }
  if (typeof obj.session_id !== 'string' || !obj.session_id) {
    return { ok: false, code: 'WS_INVALID_POSE', reason: 'Pose packet missing valid session_id.' };
  }
  if (typeof obj.seq !== 'number' || !Number.isInteger(obj.seq) || obj.seq < 0) {
    return { ok: false, code: 'WS_INVALID_POSE', reason: 'Pose packet has invalid seq.' };
  }
  if (typeof obj.t_ms !== 'number' || !Number.isFinite(obj.t_ms) || obj.t_ms < 0) {
    return { ok: false, code: 'WS_INVALID_POSE', reason: 'Pose packet has invalid t_ms.' };
  }
  if (typeof obj.tracking !== 'string' || !VALID_POSE_TRACKING.has(obj.tracking)) {
    return { ok: false, code: 'WS_INVALID_POSE', reason: 'Pose packet has invalid tracking state.' };
  }
  if (obj.source !== 'live') {
    return { ok: false, code: 'WS_INVALID_SOURCE', reason: 'Live endpoint must emit source="live".' };
  }
  if (obj.coordinate_system !== 'RH_Y_UP_HIP_RELATIVE') {
    return {
      ok: false,
      code: 'WS_INVALID_COORDINATE_SYSTEM',
      reason: 'Unexpected pose coordinate_system.',
    };
  }
  if (!Array.isArray(obj.landmarks) || obj.landmarks.length > 33) {
    return { ok: false, code: 'WS_INVALID_LANDMARKS', reason: 'Pose landmarks must be an array of <= 33 items.' };
  }

  const landmarks: PoseLandmark[] = [];
  const seenIds = new Set<number>();
  for (let i = 0; i < obj.landmarks.length; i++) {
    const item = obj.landmarks[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, code: 'WS_INVALID_LANDMARK_ITEM', reason: `Landmark ${i} is malformed.` };
    }
    const lm = item as Record<string, unknown>;
    if (typeof lm.id !== 'number' || !Number.isInteger(lm.id) || lm.id < 0 || lm.id > 32) {
      return { ok: false, code: 'WS_INVALID_LANDMARK_ID', reason: `Landmark ${i} has invalid id.` };
    }
    if (seenIds.has(lm.id)) {
      return { ok: false, code: 'WS_INVALID_LANDMARK_ID', reason: `Landmark ${lm.id} is duplicated.` };
    }
    seenIds.add(lm.id);
    if (lm.image !== null && !isFiniteTuple3(lm.image)) {
      return { ok: false, code: 'WS_INVALID_LANDMARK_IMAGE', reason: `Landmark ${lm.id} image coords invalid.` };
    }
    if (lm.world !== null && !isFiniteTuple3(lm.world)) {
      return { ok: false, code: 'WS_INVALID_LANDMARK_WORLD', reason: `Landmark ${lm.id} world coords invalid.` };
    }
    if (
      typeof lm.confidence !== 'number' ||
      !Number.isFinite(lm.confidence) ||
      lm.confidence < 0 ||
      lm.confidence > 1
    ) {
      return {
        ok: false,
        code: 'WS_INVALID_LANDMARK_CONF',
        reason: `Landmark ${lm.id} confidence out of [0,1].`,
      };
    }
    if (typeof lm.valid !== 'boolean') {
      return { ok: false, code: 'WS_INVALID_LANDMARK_VALID', reason: `Landmark ${lm.id} valid flag missing.` };
    }

    landmarks.push({
      id: lm.id,
      name:
        typeof lm.name === 'string' && lm.name
          ? lm.name
          : MEDIAPIPE_LANDMARKS[lm.id]?.name ?? `landmark_${lm.id}`,
      image: lm.image,
      world: lm.world,
      confidence: lm.confidence,
      valid: lm.valid && lm.world !== null,
    });
  }

  // Validate rotations dictionary
  if (!obj.rotations || typeof obj.rotations !== 'object' || Array.isArray(obj.rotations)) {
    return { ok: false, code: 'WS_INVALID_ROTATIONS', reason: 'Pose rotations must be an object.' };
  }

  const rotations: Partial<Record<BoneName, QuaternionTuple>> = {};
  for (const [key, val] of Object.entries(obj.rotations as Record<string, unknown>)) {
    if (!VALID_BONES.has(key as BoneName)) continue;
    if (!isFiniteTuple4(val)) {
      return { ok: false, code: 'WS_INVALID_QUATERNION', reason: `Rotation for ${key} is invalid.` };
    }
    const norm = Math.hypot(val[0], val[1], val[2], val[3]);
    if (norm < 1e-6) {
      return { ok: false, code: 'WS_ZERO_QUATERNION', reason: `Rotation for ${key} has zero norm.` };
    }
    rotations[key as BoneName] = [val[0] / norm, val[1] / norm, val[2] / norm, val[3] / norm];
  }

  // Validate metrics
  const metricsObj = obj.metrics as Record<string, unknown> | undefined;
  if (
    !metricsObj ||
    typeof metricsObj !== 'object' ||
    typeof metricsObj.inference_ms !== 'number' ||
    !Number.isFinite(metricsObj.inference_ms) ||
    metricsObj.inference_ms < 0
  ) {
    return { ok: false, code: 'WS_INVALID_METRICS', reason: 'Pose metrics.inference_ms invalid.' };
  }

  const poseMsg: WsPoseMessage = {
    type: 'pose',
    schema_version: 1,
    session_id: obj.session_id,
    seq: obj.seq,
    t_ms: obj.t_ms,
    tracking: obj.tracking as WsPoseMessage['tracking'],
    source: 'live',
    coordinate_system: 'RH_Y_UP_HIP_RELATIVE',
    landmarks,
    rotations,
    metrics: {
      inference_ms: metricsObj.inference_ms,
    },
  };

  return { ok: true, message: poseMsg };
}
