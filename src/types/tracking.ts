import type { Vec3Tuple } from './motion';

export const presets = ['performance', 'balanced', 'quality'] as const;
export const smoothingPresets = ['off', 'responsive', 'balanced', 'stable'] as const;
export const cameraBackends = ['auto', 'dshow', 'msmf'] as const;
export const models = ['lite', 'full', 'heavy'] as const;
export const workerStates = ['IDLE', 'STARTING', 'RUNNING', 'STOPPING', 'ERROR'] as const;
export const namespaces = ['body', 'left', 'right'] as const;
export type Namespace = typeof namespaces[number];
export type WorkerState = typeof workerStates[number];
export type Connection = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'expired';
export type PoseView = 'raw' | 'filtered' | 'overlay';

export interface PreviewConfig {
  max_width: number; max_height: number; jpeg_quality: number; fps: number;
  mirror: boolean; body_overlay: boolean; hand_overlay: boolean;
}
export interface TrackingConfig {
  camera_index: number; camera_backend: typeof cameraBackends[number]; preset: typeof presets[number];
  width: number | null; height: number | null; target_fps: number | null;
  pose_model: typeof models[number] | null; hands: boolean; hand_every: number | null;
  adaptive: boolean; adaptive_target_fps: number;
  smoothing: typeof smoothingPresets[number]; bone_stabilization: boolean; auto_calibrate: boolean;
  detection_confidence: number; presence_confidence: number; tracking_confidence: number; landmark_confidence: number;
  preview: PreviewConfig;
}
export const defaultTracking: TrackingConfig = {
  camera_index: 0, camera_backend: 'auto', preset: 'performance', width: null, height: null, target_fps: null,
  pose_model: null, hands: false, hand_every: null, adaptive: false, adaptive_target_fps: 24, smoothing: 'balanced',
  bone_stabilization: false, auto_calibrate: false, detection_confidence: .5, presence_confidence: .5,
  tracking_confidence: .5, landmark_confidence: .5,
  preview: { max_width: 640, max_height: 480, jpeg_quality: 75, fps: 12, mirror: false, body_overlay: true, hand_overlay: true },
};
export type RuntimePatch = Partial<Pick<TrackingConfig, 'smoothing' | 'bone_stabilization' | 'auto_calibrate'>> & { preview?: Partial<PreviewConfig> };
export type Metrics = Record<string, number | null>;
export interface Calibration {
  calibrated: boolean; timestamp: string | null; seq: number | null;
  measurements?: { shoulder_width_m: number; hip_width_m: number; torso_length_m: number; arm_lengths_m: [number, number]; leg_lengths_m: [number, number] } | null;
}
export interface TrackingStatus {
  state: WorkerState; session_id: string | null; frame_count: number; metrics: Metrics;
  started_at?: string; revision?: number; reset_pending?: boolean;
  configuration?: TrackingConfig;
  camera?: { index: number; backend: TrackingConfig['camera_backend']; requested_width: number; requested_height: number; actual_width: number | null; actual_height: number | null };
  active_pose_model?: NonNullable<TrackingConfig['pose_model']>;
  tracking_status?: 'tracked' | 'low_confidence' | 'no_person' | 'stale' | null;
  calibration?: Calibration; error?: { code: string; message: string } | null;
}
export interface LiveJoint {
  id: number; valid: boolean;
  image: Vec3Tuple | null; world: Vec3Tuple | null; canonical: Vec3Tuple | null; stabilized?: Vec3Tuple | null;
  visibility?: number | null; presence?: number | null; confidence?: number | null;
}
export type Endpoint = number | 'hips' | 'shoulders';
export interface LiveBone { parent: Endpoint; child: Endpoint; direction: Vec3Tuple | null; length_m: number | null }
export interface LiveHand {
  seq: number; t_ms: number; body_wrist_id: number; model_handedness: string | null; handedness_score: number | null;
  landmarks: LiveJoint[]; bones: LiveBone[]; angles_deg: Metrics;
}
export interface RawJoint { id: number; image: Vec3Tuple | null; world: Vec3Tuple | null }
export interface LivePose {
  type: 'pose'; schema_version: 2; session_id: string; seq: number; frame_id: number; t_ms: number;
  source: 'live'; coordinate_system: 'RH_Y_UP_HIP_RELATIVE'; tracking: NonNullable<TrackingStatus['tracking_status']>;
  body: LiveJoint[]; hands: { left: LiveHand | null; right: LiveHand | null };
  bones: LiveBone[]; angles_deg: Metrics; metrics: Metrics;
  calibration: { calibrated: boolean }; smoothing: { enabled: boolean; preset: TrackingConfig['smoothing']; bone_stabilization: boolean };
  raw?: { body: RawJoint[]; hands: { left: RawJoint[] | null; right: RawJoint[] | null } };
}
