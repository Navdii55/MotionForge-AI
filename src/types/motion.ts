export type QuaternionTuple = [number, number, number, number]; // xyzw parent-local
export type Vec3Tuple = [number, number, number];

export type BoneName =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'left_shoulder'
  | 'left_upper_arm'
  | 'left_forearm'
  | 'left_hand'
  | 'right_shoulder'
  | 'right_upper_arm'
  | 'right_forearm'
  | 'right_hand'
  | 'left_thigh'
  | 'left_shin'
  | 'left_foot'
  | 'left_toe'
  | 'right_thigh'
  | 'right_shin'
  | 'right_foot'
  | 'right_toe';

export interface PoseLandmark {
  id: number;
  name: string;
  image: [number, number, number] | null; // normalized 0..1 image coords
  world: Vec3Tuple | null; // meters, RH_Y_UP_HIP_RELATIVE
  confidence: number; // 0..1 model visibility/presence
  valid: boolean;
}

export interface MotionFrame {
  seq: number;
  t_ms: number;
  source: 'preview' | 'live';
  tracking: 'tracked' | 'low_confidence' | 'no_person' | 'stale';
  coordinate_system: 'RH_Y_UP_HIP_RELATIVE';
  root_position: Vec3Tuple;
  landmarks: PoseLandmark[];
  raw_landmarks?: PoseLandmark[];
  rotations: Record<BoneName, QuaternionTuple>;
  joint_angles_deg: {
    left_elbow: number | null;
    right_elbow: number | null;
    left_knee: number | null;
    right_knee: number | null;
    left_shoulder: number | null;
    right_shoulder: number | null;
    spine_flex: number | null;
  };
  face_blendshapes?: {
    jaw_open: number;
    brow_inner_up: number;
    smile: number;
  };
  hand_curl?: {
    left: number; // 0 open .. 1 fist
    right: number;
  };
  metrics: {
    inference_ms: number;
    confidence_avg: number;
  };
}

export interface RecordingSession {
  id: string;
  name: string;
  source: 'preview' | 'live';
  sequenceId?: string;
  duration_ms: number;
  frame_count: number;
  fps: number;
  created_at: string;
  trim_start_ms: number;
  trim_end_ms: number;
  smoothing_applied: number;
  frames: MotionFrame[];
  has_hands: boolean;
  has_face: boolean;
  notes?: string;
}

export interface ExportHistoryItem {
  id: string;
  recording_id: string;
  recording_name: string;
  format: 'json' | 'csv' | 'bvh' | 'glb' | 'fbx';
  file_name: string;
  frame_count: number;
  fps: number;
  source: 'preview' | 'live';
  created_at: string;
  status: 'completed' | 'failed';
  size_bytes: number;
}
