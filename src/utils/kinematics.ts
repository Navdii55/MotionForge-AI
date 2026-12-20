import * as THREE from 'three';
import type { BoneName, MotionFrame, PoseLandmark, QuaternionTuple, Vec3Tuple } from '@/src/types/motion';
import { MEDIAPIPE_LANDMARKS } from '../data/skeletonTopology.ts';
import { indexLandmarks, validWorld } from './landmarks.ts';

const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();

export function eulerToQuat(x: number, y: number, z: number, order: THREE.EulerOrder = 'XYZ'): QuaternionTuple {
  _euler.set(x, y, z, order);
  _quat.setFromEuler(_euler).normalize();
  return [_quat.x, _quat.y, _quat.z, _quat.w];
}

export function slerpQuat(a: QuaternionTuple, b: QuaternionTuple, t: number): QuaternionTuple {
  const qa = new THREE.Quaternion(a[0], a[1], a[2], a[3]);
  const qb = new THREE.Quaternion(b[0], b[1], b[2], b[3]);
  if (qa.dot(qb) < 0) {
    qb.set(-qb.x, -qb.y, -qb.z, -qb.w);
  }
  qa.slerp(qb, t).normalize();
  return [qa.x, qa.y, qa.z, qa.w];
}

export function lerpVec3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function angleBetweenPointsDeg(a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple): number | null {
  _vA.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  _vC.set(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
  const lenA = _vA.length();
  const lenC = _vC.length();
  if (!Number.isFinite(lenA) || !Number.isFinite(lenC) || lenA < 1e-5 || lenC < 1e-5) return null;
  _vA.divideScalar(lenA);
  _vC.divideScalar(lenC);
  const dot = THREE.MathUtils.clamp(_vA.dot(_vC), -1, 1);
  return Math.round(THREE.MathUtils.radToDeg(Math.acos(dot)) * 10) / 10;
}

/**
 * Forward kinematics solver from parent-local bone quaternions -> 33 canonical MediaPipe world landmarks
 * in RH_Y_UP_HIP_RELATIVE coordinates (meters). Ensures the 3D Skeleton view and Avatar Rig stay
 * mathematically synchronized.
 */
export function computeLandmarksFromRotations(
  rootPos: Vec3Tuple,
  rotations: Record<BoneName, QuaternionTuple>,
  confidenceBase = 0.96,
  jitterSeed = 0
): PoseLandmark[] {
  const q = (name: BoneName) => {
    const r = rotations[name] ?? [0, 0, 0, 1];
    return new THREE.Quaternion(r[0], r[1], r[2], r[3]);
  };

  // Accumulate world transforms along kinematic chains
  const hipWorldPos = new THREE.Vector3(rootPos[0], rootPos[1], rootPos[2]);
  const hipWorldQ = q('hips');

  const spinePos = hipWorldPos.clone().add(new THREE.Vector3(0, 0.14, 0).applyQuaternion(hipWorldQ));
  const spineWorldQ = hipWorldQ.clone().multiply(q('spine'));

  const chestPos = spinePos.clone().add(new THREE.Vector3(0, 0.18, 0).applyQuaternion(spineWorldQ));
  const chestWorldQ = spineWorldQ.clone().multiply(q('chest'));

  const neckBasePos = chestPos.clone().add(new THREE.Vector3(0, 0.16, 0).applyQuaternion(chestWorldQ));
  const neckWorldQ = chestWorldQ.clone().multiply(q('neck'));

  const headCenterPos = neckBasePos.clone().add(new THREE.Vector3(0, 0.13, 0).applyQuaternion(neckWorldQ));
  const headWorldQ = neckWorldQ.clone().multiply(q('head'));

  // Left arm chain
  const lClavPos = chestPos.clone().add(new THREE.Vector3(0.06, 0.13, 0).applyQuaternion(chestWorldQ));
  const lClavQ = chestWorldQ.clone().multiply(q('left_shoulder'));
  const lShoulderPos = lClavPos.clone().add(new THREE.Vector3(0.14, 0, 0).applyQuaternion(lClavQ));
  const lUpperArmQ = lClavQ.clone().multiply(q('left_upper_arm'));
  const lElbowPos = lShoulderPos.clone().add(new THREE.Vector3(0, -0.28, 0).applyQuaternion(lUpperArmQ));
  const lForearmQ = lUpperArmQ.clone().multiply(q('left_forearm'));
  const lWristPos = lElbowPos.clone().add(new THREE.Vector3(0, -0.25, 0).applyQuaternion(lForearmQ));
  const lHandQ = lForearmQ.clone().multiply(q('left_hand'));

  // Right arm chain
  const rClavPos = chestPos.clone().add(new THREE.Vector3(-0.06, 0.13, 0).applyQuaternion(chestWorldQ));
  const rClavQ = chestWorldQ.clone().multiply(q('right_shoulder'));
  const rShoulderPos = rClavPos.clone().add(new THREE.Vector3(-0.14, 0, 0).applyQuaternion(rClavQ));
  const rUpperArmQ = rClavQ.clone().multiply(q('right_upper_arm'));
  const rElbowPos = rShoulderPos.clone().add(new THREE.Vector3(0, -0.28, 0).applyQuaternion(rUpperArmQ));
  const rForearmQ = rUpperArmQ.clone().multiply(q('right_forearm'));
  const rWristPos = rElbowPos.clone().add(new THREE.Vector3(0, -0.25, 0).applyQuaternion(rForearmQ));
  const rHandQ = rForearmQ.clone().multiply(q('right_hand'));

  // Left leg chain
  const lHipPos = hipWorldPos.clone().add(new THREE.Vector3(0.105, -0.04, 0).applyQuaternion(hipWorldQ));
  const lThighQ = hipWorldQ.clone().multiply(q('left_thigh'));
  const lKneePos = lHipPos.clone().add(new THREE.Vector3(0, -0.41, 0).applyQuaternion(lThighQ));
  const lShinQ = lThighQ.clone().multiply(q('left_shin'));
  const lAnklePos = lKneePos.clone().add(new THREE.Vector3(0, -0.40, 0).applyQuaternion(lShinQ));
  const lFootQ = lShinQ.clone().multiply(q('left_foot'));
  const lToeQ = lFootQ.clone().multiply(q('left_toe'));

  // Right leg chain
  const rHipPos = hipWorldPos.clone().add(new THREE.Vector3(-0.105, -0.04, 0).applyQuaternion(hipWorldQ));
  const rThighQ = hipWorldQ.clone().multiply(q('right_thigh'));
  const rKneePos = rHipPos.clone().add(new THREE.Vector3(0, -0.41, 0).applyQuaternion(rThighQ));
  const rShinQ = rThighQ.clone().multiply(q('right_shin'));
  const rAnklePos = rKneePos.clone().add(new THREE.Vector3(0, -0.40, 0).applyQuaternion(rShinQ));
  const rFootQ = rShinQ.clone().multiply(q('right_foot'));
  const rToeQ = rFootQ.clone().multiply(q('right_toe'));

  const worldPoints: Record<number, THREE.Vector3> = {
    0: headCenterPos.clone().add(new THREE.Vector3(0, 0.02, 0.1).applyQuaternion(headWorldQ)),
    1: headCenterPos.clone().add(new THREE.Vector3(0.025, 0.045, 0.085).applyQuaternion(headWorldQ)),
    2: headCenterPos.clone().add(new THREE.Vector3(0.04, 0.045, 0.082).applyQuaternion(headWorldQ)),
    3: headCenterPos.clone().add(new THREE.Vector3(0.055, 0.045, 0.075).applyQuaternion(headWorldQ)),
    4: headCenterPos.clone().add(new THREE.Vector3(-0.025, 0.045, 0.085).applyQuaternion(headWorldQ)),
    5: headCenterPos.clone().add(new THREE.Vector3(-0.04, 0.045, 0.082).applyQuaternion(headWorldQ)),
    6: headCenterPos.clone().add(new THREE.Vector3(-0.055, 0.045, 0.075).applyQuaternion(headWorldQ)),
    7: headCenterPos.clone().add(new THREE.Vector3(0.075, 0.03, 0.01).applyQuaternion(headWorldQ)),
    8: headCenterPos.clone().add(new THREE.Vector3(-0.075, 0.03, 0.01).applyQuaternion(headWorldQ)),
    9: headCenterPos.clone().add(new THREE.Vector3(0.02, -0.02, 0.085).applyQuaternion(headWorldQ)),
    10: headCenterPos.clone().add(new THREE.Vector3(-0.02, -0.02, 0.085).applyQuaternion(headWorldQ)),

    11: lShoulderPos,
    12: rShoulderPos,
    13: lElbowPos,
    14: rElbowPos,
    15: lWristPos,
    16: rWristPos,
    17: lWristPos.clone().add(new THREE.Vector3(0.025, -0.09, -0.02).applyQuaternion(lHandQ)),
    18: rWristPos.clone().add(new THREE.Vector3(-0.025, -0.09, -0.02).applyQuaternion(rHandQ)),
    19: lWristPos.clone().add(new THREE.Vector3(0.01, -0.1, 0.02).applyQuaternion(lHandQ)),
    20: rWristPos.clone().add(new THREE.Vector3(-0.01, -0.1, 0.02).applyQuaternion(rHandQ)),
    21: lWristPos.clone().add(new THREE.Vector3(-0.02, -0.05, 0.035).applyQuaternion(lHandQ)),
    22: rWristPos.clone().add(new THREE.Vector3(0.02, -0.05, 0.035).applyQuaternion(rHandQ)),

    23: lHipPos,
    24: rHipPos,
    25: lKneePos,
    26: rKneePos,
    27: lAnklePos,
    28: rAnklePos,
    29: lAnklePos.clone().add(new THREE.Vector3(0, -0.055, -0.045).applyQuaternion(lFootQ)),
    30: rAnklePos.clone().add(new THREE.Vector3(0, -0.055, -0.045).applyQuaternion(rFootQ)),
    31: lAnklePos.clone().add(new THREE.Vector3(0, -0.06, 0.14).applyQuaternion(lToeQ)),
    32: rAnklePos.clone().add(new THREE.Vector3(0, -0.06, 0.14).applyQuaternion(rToeQ)),
  };

  return MEDIAPIPE_LANDMARKS.map((def) => {
    const p = worldPoints[def.id];
    const jitter = jitterSeed > 0 ? Math.sin(def.id * 12.9898 + jitterSeed * 78.233) * 0.006 : 0;
    const wx = Math.round((p.x + jitter) * 10000) / 10000;
    const wy = Math.round((p.y + jitter * 0.5) * 10000) / 10000;
    const wz = Math.round((p.z - jitter) * 10000) / 10000;

    // Project onto normalized 2D image coordinates (0..1) assuming camera looking at +Z
    const ix = Math.round(THREE.MathUtils.clamp(0.5 - wx * 0.42, 0.05, 0.95) * 10000) / 10000;
    const iy = Math.round(THREE.MathUtils.clamp(0.52 - (wy - 0.9) * 0.46, 0.05, 0.95) * 10000) / 10000;
    const conf = Math.round(
      THREE.MathUtils.clamp(confidenceBase - (def.id >= 17 && def.id <= 22 ? 0.05 : 0) - Math.abs(jitter) * 2, 0.72, 0.99) * 1000
    ) / 1000;

    return {
      id: def.id,
      name: def.name,
      image: [ix, iy, wz],
      world: [wx, wy, wz],
      confidence: conf,
      valid: true,
    };
  });
}

export function computeJointAngles(landmarks: PoseLandmark[]) {
  const byId = indexLandmarks(landmarks);
  const angle = (a: number, b: number, c: number) => {
    const first = validWorld(byId.get(a));
    const center = validWorld(byId.get(b));
    const last = validWorld(byId.get(c));
    return first && center && last ? angleBetweenPointsDeg(first, center, last) : null;
  };
  return {
    left_elbow: angle(11, 13, 15),
    right_elbow: angle(12, 14, 16),
    left_knee: angle(23, 25, 27),
    right_knee: angle(24, 26, 28),
    left_shoulder: angle(23, 11, 13),
    right_shoulder: angle(24, 12, 14),
    spine_flex: angle(23, 11, 0),
  };
}

export function createNeutralPoseRotations(mode: 'a-pose' | 't-pose' = 'a-pose'): Record<BoneName, QuaternionTuple> {
  const armDrop = mode === 't-pose' ? Math.PI / 2 : 0.28;
  return {
    hips: [0, 0, 0, 1],
    spine: [0, 0, 0, 1],
    chest: [0, 0, 0, 1],
    neck: [0, 0, 0, 1],
    head: [0, 0, 0, 1],
    left_shoulder: [0, 0, 0, 1],
    left_upper_arm: eulerToQuat(0, 0, armDrop),
    left_forearm: eulerToQuat(0, 0, 0),
    left_hand: [0, 0, 0, 1],
    right_shoulder: [0, 0, 0, 1],
    right_upper_arm: eulerToQuat(0, 0, -armDrop),
    right_forearm: eulerToQuat(0, 0, 0),
    right_hand: [0, 0, 0, 1],
    left_thigh: [0, 0, 0, 1],
    left_shin: [0, 0, 0, 1],
    left_foot: [0, 0, 0, 1],
    left_toe: [0, 0, 0, 1],
    right_thigh: [0, 0, 0, 1],
    right_shin: [0, 0, 0, 1],
    right_foot: [0, 0, 0, 1],
    right_toe: [0, 0, 0, 1],
  };
}

function interpolateLandmarkArrays(
  lmsA: PoseLandmark[],
  lmsB: PoseLandmark[],
  t: number
): PoseLandmark[] {
  const byId = indexLandmarks(lmsB);
  return lmsA.map((a) => {
    const b = byId.get(a.id);
    if (!b || !a.valid || !b.valid || !a.world || !b.world) {
      return { ...a, valid: false, world: null, image: null };
    }
    const world = lerpVec3(a.world, b.world, t);
    const image = a.image && b.image ? lerpVec3(a.image, b.image, t) : a.image ?? b.image;
    const confidence = Math.round((a.confidence + (b.confidence - a.confidence) * t) * 1000) / 1000;
    return {
      ...a,
      world,
      image,
      confidence,
    };
  });
}

export function interpolateMotionFrames(
  a: MotionFrame,
  b: MotionFrame,
  alpha: number,
  seqOverride?: number,
  tMsOverride?: number
): MotionFrame {
  const t = THREE.MathUtils.clamp(alpha, 0, 1);
  if (t <= 0) {
    return {
      ...a,
      seq: seqOverride ?? a.seq,
      t_ms: tMsOverride ?? a.t_ms,
    };
  }
  if (t >= 1) {
    return {
      ...b,
      seq: seqOverride ?? b.seq,
      t_ms: tMsOverride ?? b.t_ms,
    };
  }

  const rotations = { ...a.rotations };
  (Object.keys(a.rotations) as BoneName[]).forEach((bone) => {
    const qa = a.rotations[bone];
    const qb = b.rotations[bone];
    if (qa && qb) {
      rotations[bone] = slerpQuat(qa, qb, t);
    }
  });

  const landmarks = interpolateLandmarkArrays(a.landmarks, b.landmarks, t);
  const raw_landmarks =
    a.raw_landmarks && b.raw_landmarks
      ? interpolateLandmarkArrays(a.raw_landmarks, b.raw_landmarks, t)
      : a.raw_landmarks;

  return {
    ...a,
    seq: seqOverride ?? a.seq,
    t_ms: tMsOverride ?? Math.round(a.t_ms + (b.t_ms - a.t_ms) * t),
    root_position: lerpVec3(a.root_position, b.root_position, t),
    rotations,
    landmarks,
    raw_landmarks,
    joint_angles_deg: computeJointAngles(landmarks),
    hand_curl:
      a.hand_curl && b.hand_curl
        ? {
            left: a.hand_curl.left + (b.hand_curl.left - a.hand_curl.left) * t,
            right: a.hand_curl.right + (b.hand_curl.right - a.hand_curl.right) * t,
          }
        : a.hand_curl,
    face_blendshapes:
      a.face_blendshapes && b.face_blendshapes
        ? {
            jaw_open: a.face_blendshapes.jaw_open + (b.face_blendshapes.jaw_open - a.face_blendshapes.jaw_open) * t,
            brow_inner_up:
              a.face_blendshapes.brow_inner_up +
              (b.face_blendshapes.brow_inner_up - a.face_blendshapes.brow_inner_up) * t,
            smile: a.face_blendshapes.smile + (b.face_blendshapes.smile - a.face_blendshapes.smile) * t,
          }
        : a.face_blendshapes,
    metrics: {
      inference_ms: a.metrics.inference_ms + (b.metrics.inference_ms - a.metrics.inference_ms) * t,
      confidence_avg:
        Math.round((a.metrics.confidence_avg + (b.metrics.confidence_avg - a.metrics.confidence_avg) * t) * 1000) /
        1000,
    },
  };
}

/**
 * Temporal low-pass smoothing across neighboring frames based on smoothing parameter (0..1).
 * At smoothing=0, returns original frame (or raw jittered landmarks when present).
 */
export function getTemporallySmoothedFrame(
  frames: MotionFrame[],
  index: number,
  smoothing: number
): MotionFrame | null {
  if (frames.length === 0) return null;
  const idx = Math.max(0, Math.min(frames.length - 1, index));
  const center = frames[idx];
  if (smoothing <= 0.05) {
    return center.raw_landmarks ? { ...center, landmarks: center.raw_landmarks } : center;
  }

  const radius = Math.max(1, Math.round(smoothing * 4));
  const start = Math.max(0, idx - radius);
  const end = Math.min(frames.length - 1, idx + radius);
  if (start === end) return center;

  let accumRoot: Vec3Tuple = [0, 0, 0];
  let totalW = 0;
  const accumRot: Partial<Record<BoneName, THREE.Quaternion>> = {};
  const accumWorld: Vec3Tuple[] = center.landmarks.map(() => [0, 0, 0]);
  const worldW: number[] = center.landmarks.map(() => 0);
  const centerSlots = new Map(center.landmarks.map((lm, index) => [lm.id, index]));

  for (let i = start; i <= end; i++) {
    const f = frames[i];
    const dist = Math.abs(i - idx);
    const w = Math.exp(-(dist * dist) / (2 * Math.max(0.5, smoothing * 2.2) ** 2));
    totalW += w;
    accumRoot = [
      accumRoot[0] + f.root_position[0] * w,
      accumRoot[1] + f.root_position[1] * w,
      accumRoot[2] + f.root_position[2] * w,
    ];

    (Object.keys(center.rotations) as BoneName[]).forEach((bone) => {
      const q = f.rotations[bone];
      if (!q) return;
      if (!accumRot[bone]) {
        accumRot[bone] = new THREE.Quaternion(q[0] * w, q[1] * w, q[2] * w, q[3] * w);
      } else {
        const cur = accumRot[bone]!;
        const sign = cur.x * q[0] + cur.y * q[1] + cur.z * q[2] + cur.w * q[3] < 0 ? -1 : 1;
        cur.x += q[0] * w * sign;
        cur.y += q[1] * w * sign;
        cur.z += q[2] * w * sign;
        cur.w += q[3] * w * sign;
      }
    });

    f.landmarks.forEach((lm) => {
      const lmIdx = centerSlots.get(lm.id);
      if (lmIdx !== undefined && lm.valid && lm.world) {
        accumWorld[lmIdx][0] += lm.world[0] * w;
        accumWorld[lmIdx][1] += lm.world[1] * w;
        accumWorld[lmIdx][2] += lm.world[2] * w;
        worldW[lmIdx] += w;
      }
    });
  }

  const rotations = { ...center.rotations };
  (Object.keys(accumRot) as BoneName[]).forEach((bone) => {
    const q = accumRot[bone]!;
    q.normalize();
    rotations[bone] = [q.x, q.y, q.z, q.w];
  });

  const landmarks = center.landmarks.map((lm, lmIdx) => {
    const w = worldW[lmIdx];
    if (!lm.valid || !lm.world || w <= 0) return lm;
    return {
      ...lm,
      world: [
        Math.round((accumWorld[lmIdx][0] / w) * 10000) / 10000,
        Math.round((accumWorld[lmIdx][1] / w) * 10000) / 10000,
        Math.round((accumWorld[lmIdx][2] / w) * 10000) / 10000,
      ] as Vec3Tuple,
    };
  });

  return {
    ...center,
    root_position: [accumRoot[0] / totalW, accumRoot[1] / totalW, accumRoot[2] / totalW],
    rotations,
    landmarks,
    joint_angles_deg: computeJointAngles(landmarks),
  };
}

export function applyCalibrationOffsetToFrame(
  frame: MotionFrame,
  calibration: { rootOffset: Vec3Tuple; invHipsQuat: QuaternionTuple } | null
): MotionFrame {
  if (!calibration) return frame;

  const invQ = new THREE.Quaternion(...calibration.invHipsQuat);
  const hipsQ = new THREE.Quaternion(...(frame.rotations.hips ?? [0, 0, 0, 1]));
  const alignedHips = invQ.clone().multiply(hipsQ).normalize();

  const offsetVec = new THREE.Vector3(...calibration.rootOffset);
  const rootPos: Vec3Tuple = [
    frame.root_position[0] - offsetVec.x,
    frame.root_position[1] - offsetVec.y,
    frame.root_position[2] - offsetVec.z,
  ];

  const vTmp = new THREE.Vector3();
  const landmarks = frame.landmarks.map((lm) => {
    if (!lm.valid || !lm.world) return lm;
    vTmp.set(
      lm.world[0] - offsetVec.x,
      lm.world[1] - offsetVec.y,
      lm.world[2] - offsetVec.z
    );
    vTmp.applyQuaternion(invQ);
    return {
      ...lm,
      world: [
        Math.round(vTmp.x * 10000) / 10000,
        Math.round(vTmp.y * 10000) / 10000,
        Math.round(vTmp.z * 10000) / 10000,
      ] as Vec3Tuple,
    };
  });

  return {
    ...frame,
    root_position: rootPos,
    rotations: {
      ...frame.rotations,
      hips: [alignedHips.x, alignedHips.y, alignedHips.z, alignedHips.w],
    },
    landmarks,
  };
}

