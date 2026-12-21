import type { BoneName, PoseLandmark, QuaternionTuple } from './motion';
import type { WorkerState } from './tracking';

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  engine?: {
    available: boolean; streaming_ready: boolean; worker_state: WorkerState;
    models: Record<'lite' | 'full' | 'heavy' | 'hands', boolean>;
    transports: string[]; pose_versions: number[]; features: string[];
  };
  capabilities: {
    webcam: boolean;
    camera_discovery?: boolean;
    canonical_skeleton?: boolean;
    stabilized_skeleton?: boolean;
    tracking_config?: boolean;
    live_metrics?: boolean;
    video_upload: boolean;
    pose_landmarker: boolean;
    hand_landmarker: boolean;
    face_landmarker: boolean;
    calibration?: boolean;
    recordings?: boolean;
    settings?: boolean;
    exporters: {
      json: boolean;
      csv: boolean;
      bvh: boolean;
      glb: boolean;
      fbx: boolean;
    };
  };
}

export interface CaptureDevice {
  id: string;
  label: string;
  max_width?: number;
  max_height?: number;
  default_fps?: number;
}

export interface CaptureStartRequest {
  camera_id: string;
  width: number;
  height: number;
  target_fps: number;
}

export interface CaptureStartResponse {
  session_id: string;
  status: 'starting' | 'active';
}

export interface CaptureStatusResponse {
  session_id: string | null;
  state: 'idle' | 'starting' | 'active' | 'stopping' | 'error';
  measured_fps: number;
  inference_ms: number;
  latency_ms: number;
  dropped_frames: number;
  tracking_state?: 'tracked' | 'low_confidence' | 'no_person';
}

export interface CalibrationResponse {
  calibrated: boolean;
  timestamp: string;
  visible_joints: number;
  message?: string;
}

export interface RecordStartResponse {
  recording_id: string;
}

export interface RecordingMetadata {
  id: string;
  session_id: string;
  name: string;
  duration_ms: number;
  frame_count: number;
  state: 'ready' | 'processing' | 'incomplete' | 'failed';
  created_at: string;
}

export interface VideoJobResponse {
  job_id: string;
  state: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  error?: ApiError;
  result_id?: string;
}

export interface ExportRequest {
  recording_id: string;
  revision_id?: string;
  format: 'json' | 'csv' | 'bvh' | 'glb' | 'fbx';
  options: {
    fps: number;
    frame_start: number;
    frame_end: number;
    include_raw?: boolean;
    include_confidence?: boolean;
  };
}

export interface ExportJobResponse {
  job_id: string;
  state: 'queued' | 'processing' | 'completed' | 'failed';
  download_url?: string;
  error?: ApiError;
}

export interface SystemMetricsResponse {
  capture_fps: number;
  inference_fps: number;
  render_fps: number;
  e2e_latency_ms: number;
  dropped_frames: number;
  cpu_percent?: number;
  memory_mb?: number;
}

export interface WsPoseMessage {
  type: 'pose';
  schema_version: number;
  session_id: string;
  seq: number;
  t_ms: number;
  tracking: 'tracked' | 'low_confidence' | 'no_person' | 'stale';
  source: 'live';
  coordinate_system: 'RH_Y_UP_HIP_RELATIVE';
  landmarks: PoseLandmark[];
  rotations: Partial<Record<BoneName, QuaternionTuple>>;
  metrics: {
    inference_ms: number;
  };
}

export interface WsStatusMessage {
  type: 'status';
  session_id: string;
  state: 'starting' | 'tracked' | 'low_confidence' | 'no_person' | 'stale' | 'stopped' | 'error';
  message?: string;
}

export interface WsErrorMessage {
  type: 'error';
  session_id?: string;
  code: string;
  message: string;
}

export type WsServerMessage = WsPoseMessage | WsStatusMessage | WsErrorMessage;
