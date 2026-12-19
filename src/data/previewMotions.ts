import type { BoneName, MotionFrame, QuaternionTuple, RecordingSession, Vec3Tuple } from '@/src/types/motion';
import type { PreviewSequenceId } from '@/src/types/studio';
import { computeJointAngles, computeLandmarksFromRotations, eulerToQuat } from '@/src/utils/kinematics';

export interface PreviewSequenceMetadata {
  id: PreviewSequenceId;
  label: string;
  durationMs: number;
  fps: number;
  description: string;
}

export const PREVIEW_SEQUENCES: PreviewSequenceMetadata[] = [
  {
    id: 'idle',
    label: 'Idle',
    durationMs: 4000,
    fps: 30,
    description: 'Neutral breathing cycle, subtle weight shift, and balanced stance.',
  },
  {
    id: 'walking',
    label: 'Walking',
    durationMs: 4000,
    fps: 30,
    description: 'Biomechanically synchronized gait cycle with pelvic counter-rotation and arm swing.',
  },
  {
    id: 'running',
    label: 'Running',
    durationMs: 3600,
    fps: 30,
    description: 'Athletic stride with forward torso lean, high knee drive, and elbow pump.',
  },
  {
    id: 'dancing',
    label: 'Dancing',
    durationMs: 4800,
    fps: 30,
    description: 'Rhythmic groove bounce, torso isolations, shoulder pops, and alternating arm waves.',
  },
  {
    id: 'squatting',
    label: 'Squatting',
    durationMs: 4200,
    fps: 30,
    description: 'Deep athletic squat descent, hip hinge, knee flexion, and arm counterbalance.',
  },
  {
    id: 'martial-arts',
    label: 'Martial Arts',
    durationMs: 4800,
    fps: 30,
    description: 'Guard stance, jab-cross combo, torso pivot, and controlled front-kick recovery.',
  },
  {
    id: 'arm-gestures',
    label: 'Arm Gestures',
    durationMs: 4400,
    fps: 30,
    description: 'Upper-body reach, presentation gestures, wrist rotation, and finger curl articulation.',
  },
];

function evaluateSequencePose(
  sequenceId: PreviewSequenceId,
  tSec: number,
  durationSec: number
): {
  rootPos: Vec3Tuple;
  rotations: Record<BoneName, QuaternionTuple>;
  handCurl: { left: number; right: number };
  faceBlendshapes: { jaw_open: number; brow_inner_up: number; smile: number };
} {
  const phase = (tSec / durationSec) * Math.PI * 2;

  // Base neutral pose values
  let rootPos: Vec3Tuple = [0, 0.91, 0];
  let hipsE: Vec3Tuple = [0, 0, 0];
  let spineE: Vec3Tuple = [0, 0, 0];
  let chestE: Vec3Tuple = [0, 0, 0];
  let neckE: Vec3Tuple = [0, 0, 0];
  let headE: Vec3Tuple = [0, 0, 0];

  let lClavE: Vec3Tuple = [0, 0, 0];
  let rClavE: Vec3Tuple = [0, 0, 0];
  let lArmE: Vec3Tuple = [0.06, 0, 0.24];
  let rArmE: Vec3Tuple = [0.06, 0, -0.24];
  let lForeE: Vec3Tuple = [-0.22, 0, 0];
  let rForeE: Vec3Tuple = [-0.22, 0, 0];
  let lHandE: Vec3Tuple = [0, 0, 0];
  let rHandE: Vec3Tuple = [0, 0, 0];

  let lThighE: Vec3Tuple = [0, 0, 0.04];
  let rThighE: Vec3Tuple = [0, 0, -0.04];
  let lShinE: Vec3Tuple = [0.04, 0, 0];
  let rShinE: Vec3Tuple = [0.04, 0, 0];
  let lFootE: Vec3Tuple = [-0.04, 0, 0];
  let rFootE: Vec3Tuple = [-0.04, 0, 0];
  let lToeE: Vec3Tuple = [0, 0, 0];
  let rToeE: Vec3Tuple = [0, 0, 0];

  let handCurl = { left: 0.22, right: 0.22 };
  let faceBlendshapes = { jaw_open: 0.03, brow_inner_up: 0.1, smile: 0.15 };

  if (sequenceId === 'idle') {
    const breath = Math.sin(phase * 2);
    const sway = Math.sin(phase);
    rootPos = [sway * 0.025, 0.91 + breath * 0.005, 0];
    hipsE = [0.02, sway * 0.04, sway * -0.03];
    spineE = [-0.02 + breath * 0.02, -sway * 0.03, sway * 0.02];
    chestE = [breath * 0.035, 0, 0];
    neckE = [breath * -0.02, Math.sin(phase * 1.5) * 0.08, 0];
    headE = [Math.sin(phase) * 0.04, Math.sin(phase * 1.5) * 0.12, Math.cos(phase) * 0.03];
    lArmE = [0.06 + breath * 0.03, 0, 0.22 + breath * 0.02];
    rArmE = [0.06 + breath * 0.03, 0, -0.22 - breath * 0.02];
    lForeE = [-0.28 + Math.sin(phase) * 0.06, 0.1, 0];
    rForeE = [-0.28 - Math.sin(phase) * 0.06, -0.1, 0];
    lThighE = [-0.03, 0.04, 0.04 + sway * 0.02];
    rThighE = [-0.03, -0.04, -0.04 + sway * 0.02];
    handCurl = { left: 0.25 + breath * 0.05, right: 0.25 + breath * 0.05 };
  } else if (sequenceId === 'walking') {
    const c = phase * 3; // 3 full gait cycles
    const s = Math.sin(c);
    const cs = Math.cos(c);
    const bounce = Math.abs(Math.sin(c));

    rootPos = [Math.sin(c) * 0.02, 0.885 + bounce * 0.045, Math.sin(phase) * 0.04];
    hipsE = [0.03, -s * 0.14, s * 0.06];
    spineE = [0.04, s * 0.09, -s * 0.04];
    chestE = [0.03, s * 0.12, 0];
    headE = [-0.04, -s * 0.05, 0];

    // Opposite arm swing
    lArmE = [s * 0.48 + 0.05, 0, 0.18];
    rArmE = [-s * 0.48 + 0.05, 0, -0.18];
    lForeE = [-0.35 - Math.max(0, -s) * 0.35, 0.1, 0];
    rForeE = [-0.35 - Math.max(0, s) * 0.35, -0.1, 0];

    // Legs (negative X rotates thigh forward in right-handed Y-up)
    lThighE = [-s * 0.46, 0, 0.03];
    rThighE = [s * 0.46, 0, -0.03];
    lShinE = [Math.max(0.05, (s > 0 ? cs * 0.65 : 0.12) + Math.max(0, s) * 0.65), 0, 0];
    rShinE = [Math.max(0.05, (s < 0 ? -cs * 0.65 : 0.12) + Math.max(0, -s) * 0.65), 0, 0];
    lFootE = [s * 0.22 - 0.08, 0, 0];
    rFootE = [-s * 0.22 - 0.08, 0, 0];
    lToeE = [Math.max(0, s) * 0.25, 0, 0];
    rToeE = [Math.max(0, -s) * 0.25, 0, 0];
    handCurl = { left: 0.35, right: 0.35 };
  } else if (sequenceId === 'running') {
    const c = phase * 4; // 4 stride cycles
    const s = Math.sin(c);
    const cs = Math.cos(c);
    const bounce = Math.abs(Math.sin(c));

    rootPos = [Math.sin(c) * 0.025, 0.85 + bounce * 0.09, Math.sin(c * 2) * 0.02];
    hipsE = [0.14, -s * 0.18, s * 0.07];
    spineE = [0.12, s * 0.14, -s * 0.05];
    chestE = [0.08, s * 0.16, 0];
    neckE = [-0.12, 0, 0];
    headE = [-0.12, -s * 0.06, 0];

    lArmE = [s * 0.85, 0, 0.22];
    rArmE = [-s * 0.85, 0, -0.22];
    lForeE = [-1.25 - s * 0.25, 0.2, 0];
    rForeE = [-1.25 + s * 0.25, -0.2, 0];

    lThighE = [-s * 0.82 - 0.1, 0, 0.04];
    rThighE = [s * 0.82 - 0.1, 0, -0.04];
    lShinE = [Math.max(0.15, (cs < 0 ? 1.25 : 0.35) + Math.max(0, -s) * 0.7), 0, 0];
    rShinE = [Math.max(0.15, (cs > 0 ? 1.25 : 0.35) + Math.max(0, s) * 0.7), 0, 0];
    lFootE = [s * 0.3 - 0.12, 0, 0];
    rFootE = [-s * 0.3 - 0.12, 0, 0];
    handCurl = { left: 0.75, right: 0.75 };
  } else if (sequenceId === 'dancing') {
    const beat = phase * 4;
    const groove = Math.abs(Math.sin(beat));
    const sway = Math.sin(beat * 0.5);

    rootPos = [sway * 0.12, 0.84 + groove * 0.07, 0];
    hipsE = [0.05, sway * 0.24, sway * 0.14];
    spineE = [groove * 0.08, -sway * 0.16, -sway * 0.1];
    chestE = [-groove * 0.06, sway * 0.22, Math.cos(beat) * 0.08];
    headE = [Math.sin(beat) * 0.12, -sway * 0.15, Math.sin(beat * 0.5) * 0.1];

    lClavE = [0, 0, Math.max(0, Math.sin(beat)) * 0.16];
    rClavE = [0, 0, -Math.max(0, -Math.sin(beat)) * 0.16];
    lArmE = [-0.55 + Math.sin(beat) * 0.55, 0.2, 0.65 + Math.cos(beat) * 0.35];
    rArmE = [-0.55 - Math.sin(beat) * 0.55, -0.2, -0.65 + Math.cos(beat) * 0.35];
    lForeE = [-1.1 + Math.sin(beat * 2) * 0.4, 0.3, 0];
    rForeE = [-1.1 - Math.sin(beat * 2) * 0.4, -0.3, 0];
    lHandE = [Math.sin(beat * 2) * 0.35, 0, 0.2];
    rHandE = [-Math.sin(beat * 2) * 0.35, 0, -0.2];

    const kneeBend = 0.22 + (1 - groove) * 0.26;
    lThighE = [-kneeBend * 0.55, 0.08, 0.12 + sway * 0.08];
    rThighE = [-kneeBend * 0.55, -0.08, -0.12 + sway * 0.08];
    lShinE = [kneeBend, 0, 0];
    rShinE = [kneeBend, 0, 0];
    lFootE = [-kneeBend * 0.45, 0, 0];
    rFootE = [-kneeBend * 0.45, 0, 0];
    handCurl = { left: 0.15, right: 0.15 };
    faceBlendshapes = { jaw_open: 0.18, brow_inner_up: 0.28, smile: 0.65 };
  } else if (sequenceId === 'squatting') {
    // Smooth 2-rep squat profile (0..1 depth)
    const raw = (1 - Math.cos(phase * 2)) * 0.5;
    const depth = Math.pow(raw, 1.2);

    rootPos = [0, 0.91 - depth * 0.38, -depth * 0.11];
    hipsE = [depth * 0.36, 0, 0];
    spineE = [depth * 0.22, 0, 0];
    chestE = [depth * 0.12, 0, 0];
    neckE = [-depth * 0.25, 0, 0];
    headE = [-depth * 0.18, 0, 0];

    // Arms raise forward to counterbalance
    lArmE = [-depth * 1.38 + 0.08, 0.1, 0.22 - depth * 0.08];
    rArmE = [-depth * 1.38 + 0.08, -0.1, -0.22 + depth * 0.08];
    lForeE = [-0.25 - depth * 0.15, 0, 0];
    rForeE = [-0.25 - depth * 0.15, 0, 0];

    // Deep knee & hip flexion
    lThighE = [-depth * 1.35, 0.12, 0.14];
    rThighE = [-depth * 1.35, -0.12, -0.14];
    lShinE = [depth * 1.85 + 0.04, 0, 0];
    rShinE = [depth * 1.85 + 0.04, 0, 0];
    lFootE = [-depth * 0.5 - 0.04, 0, 0];
    rFootE = [-depth * 0.5 - 0.04, 0, 0];
    handCurl = { left: 0.45 * depth + 0.2, right: 0.45 * depth + 0.2 };
  } else if (sequenceId === 'martial-arts') {
    const p = (tSec / durationSec) % 1;
    // 0..0.25: guard stance, 0.25..0.5: left jab + right cross, 0.5..0.8: front kick, 0.8..1.0: reset
    const guard = 1;
    let jab = 0;
    let cross = 0;
    let kick = 0;
    if (p >= 0.2 && p < 0.38) jab = Math.sin(((p - 0.2) / 0.18) * Math.PI);
    if (p >= 0.35 && p < 0.55) cross = Math.sin(((p - 0.35) / 0.2) * Math.PI);
    if (p >= 0.58 && p < 0.86) kick = Math.sin(((p - 0.58) / 0.28) * Math.PI);

    const stanceDrop = 0.08 * guard;
    rootPos = [0, 0.88 - stanceDrop + kick * 0.05, 0];
    hipsE = [0.06 - kick * 0.22, -0.45 + cross * 0.48 + kick * 0.28, 0];
    spineE = [0.08 - kick * 0.15, 0.1 + cross * 0.25 - jab * 0.18, 0];
    chestE = [0.05, 0.15 + cross * 0.2 - jab * 0.2, 0];
    headE = [-0.08, 0.15 - cross * 0.3, 0];

    lArmE = [-0.85 - jab * 0.65, 0.35 - jab * 0.35, 0.35 - jab * 0.25];
    lForeE = [-1.65 + jab * 1.45, 0.4, 0];
    rArmE = [-0.9 - cross * 0.72, -0.3 + cross * 0.3, -0.32 + cross * 0.22];
    rForeE = [-1.75 + cross * 1.55, -0.4, 0];

    lThighE = [-0.32, 0.12, 0.14];
    lShinE = [0.46, 0, 0];
    lFootE = [-0.14, 0, 0];

    rThighE = [-0.36 - kick * 1.15, -0.15, -0.16];
    rShinE = [0.48 + Math.sin(kick * Math.PI) * 0.9 - kick * 0.45, 0, 0];
    rFootE = [-0.12 + kick * 0.35, 0, 0];
    handCurl = { left: 0.95, right: 0.95 };
    faceBlendshapes = { jaw_open: 0.22 * (cross + kick), brow_inner_up: 0.45, smile: 0.05 };
  } else if (sequenceId === 'arm-gestures') {
    const waveL = Math.sin(phase * 2);
    const waveR = Math.cos(phase * 2);
    const lift = (Math.sin(phase) + 1) * 0.5;

    rootPos = [0, 0.91, 0];
    hipsE = [0, Math.sin(phase) * 0.08, 0];
    spineE = [0, Math.sin(phase) * 0.1, 0];
    chestE = [-0.04, Math.sin(phase) * 0.12, 0];
    headE = [Math.sin(phase * 2) * 0.08, Math.sin(phase) * 0.22, 0];

    lClavE = [0, 0, lift * 0.18];
    rClavE = [0, 0, -lift * 0.18];
    lArmE = [-0.7 - lift * 0.75, 0.35 + waveL * 0.3, 0.45 + waveL * 0.45];
    rArmE = [-0.65 - (1 - lift) * 0.65, -0.35 + waveR * 0.3, -0.45 + waveR * 0.45];
    lForeE = [-1.05 + waveL * 0.45, 0.5, 0];
    rForeE = [-1.05 + waveR * 0.45, -0.5, 0];
    lHandE = [Math.sin(phase * 4) * 0.35, Math.cos(phase * 3) * 0.25, 0];
    rHandE = [Math.cos(phase * 4) * 0.35, Math.sin(phase * 3) * 0.25, 0];
    handCurl = {
      left: 0.1 + Math.max(0, waveL) * 0.65,
      right: 0.1 + Math.max(0, waveR) * 0.65,
    };
    faceBlendshapes = { jaw_open: 0.12 + lift * 0.15, brow_inner_up: 0.3, smile: 0.45 };
  }

  const rotations: Record<BoneName, QuaternionTuple> = {
    hips: eulerToQuat(hipsE[0], hipsE[1], hipsE[2]),
    spine: eulerToQuat(spineE[0], spineE[1], spineE[2]),
    chest: eulerToQuat(chestE[0], chestE[1], chestE[2]),
    neck: eulerToQuat(neckE[0], neckE[1], neckE[2]),
    head: eulerToQuat(headE[0], headE[1], headE[2]),
    left_shoulder: eulerToQuat(lClavE[0], lClavE[1], lClavE[2]),
    left_upper_arm: eulerToQuat(lArmE[0], lArmE[1], lArmE[2]),
    left_forearm: eulerToQuat(lForeE[0], lForeE[1], lForeE[2]),
    left_hand: eulerToQuat(lHandE[0], lHandE[1], lHandE[2]),
    right_shoulder: eulerToQuat(rClavE[0], rClavE[1], rClavE[2]),
    right_upper_arm: eulerToQuat(rArmE[0], rArmE[1], rArmE[2]),
    right_forearm: eulerToQuat(rForeE[0], rForeE[1], rForeE[2]),
    right_hand: eulerToQuat(rHandE[0], rHandE[1], rHandE[2]),
    left_thigh: eulerToQuat(lThighE[0], lThighE[1], lThighE[2]),
    left_shin: eulerToQuat(lShinE[0], lShinE[1], lShinE[2]),
    left_foot: eulerToQuat(lFootE[0], lFootE[1], lFootE[2]),
    left_toe: eulerToQuat(lToeE[0], lToeE[1], lToeE[2]),
    right_thigh: eulerToQuat(rThighE[0], rThighE[1], rThighE[2]),
    right_shin: eulerToQuat(rShinE[0], rShinE[1], rShinE[2]),
    right_foot: eulerToQuat(rFootE[0], rFootE[1], rFootE[2]),
    right_toe: eulerToQuat(rToeE[0], rToeE[1], rToeE[2]),
  };

  return { rootPos, rotations, handCurl, faceBlendshapes };
}

const sequenceCache = new Map<PreviewSequenceId, MotionFrame[]>();

export function getPreviewSequenceFrames(sequenceId: PreviewSequenceId): MotionFrame[] {
  const cached = sequenceCache.get(sequenceId);
  if (cached) return cached;

  const meta = PREVIEW_SEQUENCES.find((s) => s.id === sequenceId) ?? PREVIEW_SEQUENCES[0];
  const frameCount = Math.round((meta.durationMs / 1000) * meta.fps);
  const dtMs = 1000 / meta.fps;
  const frames: MotionFrame[] = [];

  for (let i = 0; i < frameCount; i++) {
    const tMs = Math.round(i * dtMs);
    const tSec = tMs / 1000;
    const pose = evaluateSequencePose(sequenceId, tSec, meta.durationMs / 1000);
    const filteredLandmarks = computeLandmarksFromRotations(pose.rootPos, pose.rotations, 0.96, 0);
    const rawLandmarks = computeLandmarksFromRotations(pose.rootPos, pose.rotations, 0.94, i + 1);
    const angles = computeJointAngles(filteredLandmarks);

    const confAvg =
      Math.round(
        (filteredLandmarks.reduce((acc, lm) => acc + lm.confidence, 0) / filteredLandmarks.length) * 1000
      ) / 1000;

    frames.push({
      seq: i,
      t_ms: tMs,
      source: 'preview',
      tracking: 'tracked',
      coordinate_system: 'RH_Y_UP_HIP_RELATIVE',
      root_position: pose.rootPos,
      landmarks: filteredLandmarks,
      raw_landmarks: rawLandmarks,
      rotations: pose.rotations,
      joint_angles_deg: angles,
      face_blendshapes: pose.faceBlendshapes,
      hand_curl: pose.handCurl,
      metrics: {
        inference_ms: 0, // Preview fixtures do not run AI inference
        confidence_avg: confAvg,
      },
    });
  }

  sequenceCache.set(sequenceId, frames);
  return frames;
}

export function createSeedPreviewRecordings(): RecordingSession[] {
  const walking = getPreviewSequenceFrames('walking');
  const martial = getPreviewSequenceFrames('martial-arts');
  const squat = getPreviewSequenceFrames('squatting');

  return [
    {
      id: 'demo-walk-01',
      name: 'Demo — Gait Cycle Reference',
      source: 'preview',
      sequenceId: 'walking',
      duration_ms: walking[walking.length - 1]?.t_ms ?? 4000,
      frame_count: walking.length,
      fps: 30,
      created_at: '2026-12-16T10:15:00.000Z',
      trim_start_ms: 0,
      trim_end_ms: walking[walking.length - 1]?.t_ms ?? 4000,
      smoothing_applied: 0.65,
      frames: walking,
      has_hands: true,
      has_face: true,
      notes: 'Demonstration fixture sequence (Preview mode)',
    },
    {
      id: 'demo-martial-02',
      name: 'Demo — Strike & Front Kick',
      source: 'preview',
      sequenceId: 'martial-arts',
      duration_ms: martial[martial.length - 1]?.t_ms ?? 4800,
      frame_count: martial.length,
      fps: 30,
      created_at: '2026-12-17T14:30:00.000Z',
      trim_start_ms: 0,
      trim_end_ms: martial[martial.length - 1]?.t_ms ?? 4800,
      smoothing_applied: 0.55,
      frames: martial,
      has_hands: true,
      has_face: true,
      notes: 'Demonstration fixture sequence (Preview mode)',
    },
    {
      id: 'demo-squat-03',
      name: 'Demo — Squat Biomechanics',
      source: 'preview',
      sequenceId: 'squatting',
      duration_ms: squat[squat.length - 1]?.t_ms ?? 4200,
      frame_count: squat.length,
      fps: 30,
      created_at: '2026-12-18T01:20:00.000Z',
      trim_start_ms: 0,
      trim_end_ms: squat[squat.length - 1]?.t_ms ?? 4200,
      smoothing_applied: 0.7,
      frames: squat,
      has_hands: true,
      has_face: true,
      notes: 'Demonstration fixture sequence (Preview mode)',
    },
  ];
}
