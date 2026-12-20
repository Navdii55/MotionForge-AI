import * as THREE from 'three';
import { create } from 'zustand';
import type { CaptureDevice, HealthResponse, SystemMetricsResponse, WsPoseMessage } from '@/src/types/api';
import type { AvatarStyleId, CustomGlbAsset, RestPoseMode } from '@/src/types/avatar';
import type { BoneName, MotionFrame, QuaternionTuple, Vec3Tuple } from '@/src/types/motion';
import type { AppPage, BackendStatus, CameraPreset, StudioMode, TrackingState } from '@/src/types/studio';
import { apiClient, BackendApiError } from '@/src/services/apiClient';
import { poseSocket } from '@/src/services/poseSocket';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { computeJointAngles } from '@/src/utils/kinematics';

export interface CalibrationOffset {
  rootOffset: Vec3Tuple;
  invHipsQuat: QuaternionTuple;
}

export interface StudioState {
  activePage: AppPage;
  mode: StudioMode;
  backendStatus: BackendStatus;
  backendVersion: string | null;
  backendCapabilities: HealthResponse['capabilities'] | null;
  backendError: string | null;
  availableDevices: CaptureDevice[];

  // Layout
  sidebarCollapsed: boolean;
  rightPanelOpen: boolean;
  timelineExpanded: boolean;
  fullscreenTarget: 'none' | 'camera' | 'avatar' | 'main';

  // Viewport & Tracking Controls
  bodyTracking: boolean;
  handTracking: boolean;
  faceTracking: boolean;
  motionSmoothing: number;
  confidenceThreshold: number;
  showJoints: boolean;
  showSkeleton: boolean;
  showFloorGrid: boolean;
  showAxes: boolean;
  showJointLabels: boolean;
  poseFilterView: 'filtered' | 'raw';
  wireframe: boolean;
  mirrorDisplay: boolean;
  trackingQuality: 'lite' | 'balanced' | 'high';
  cameraPreset: CameraPreset;
  cameraResetNonce: number;
  selectedJointId: number | null;
  isCalibrated: boolean;
  calibratedAt: string | null;
  calibrationOffset: CalibrationOffset | null;

  // Avatar studio
  selectedAvatarId: AvatarStyleId;
  avatarScale: number;
  avatarPrimaryColor: string | null;
  studioLightIntensity: number;
  restPoseMode: RestPoseMode;
  showRestPoseOverride: boolean;
  customGlb: CustomGlbAsset | null;
  boneMapping: Partial<Record<BoneName, string>>;

  // Preview browser webcam (opt-in only, zero fake AI)
  browserWebcamEnabled: boolean;
  browserWebcamError: string | null;

  // Live AI capture state
  liveSessionId: string | null;
  liveCaptureActive: boolean;
  liveRecordingActive: boolean;
  liveRecordingId: string | null;
  liveRecordingStartMs: number | null;
  liveTrackingState: TrackingState;
  liveLatestFrame: MotionFrame | null;
  liveMetrics: SystemMetricsResponse | null;
  liveError: string | null;

  // Preview recording state (captures selected interval only)
  previewRecordingActive: boolean;
  previewRecordingStartMs: number | null;
  previewCapturedFrames: MotionFrame[];

  // Actions
  setPage: (page: AppPage) => void;
  setMode: (mode: StudioMode) => Promise<void>;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  setTimelineExpanded: (expanded: boolean) => void;
  setFullscreenTarget: (target: 'none' | 'camera' | 'avatar' | 'main') => void;
  setCameraPreset: (preset: CameraPreset) => void;
  triggerCameraReset: () => void;
  setSelectedJointId: (id: number | null) => void;

  setTrackingControl: <
    K extends
      | 'bodyTracking'
      | 'handTracking'
      | 'faceTracking'
      | 'motionSmoothing'
      | 'confidenceThreshold'
      | 'showJoints'
      | 'showSkeleton'
      | 'showFloorGrid'
      | 'showAxes'
      | 'showJointLabels'
      | 'poseFilterView'
      | 'wireframe'
      | 'mirrorDisplay'
      | 'trackingQuality'
  >(
    key: K,
    value: StudioState[K]
  ) => void;

  setAvatarConfig: <
    K extends
      | 'selectedAvatarId'
      | 'avatarScale'
      | 'avatarPrimaryColor'
      | 'studioLightIntensity'
      | 'restPoseMode'
      | 'showRestPoseOverride'
  >(
    key: K,
    value: StudioState[K]
  ) => void;
  setCustomGlb: (asset: CustomGlbAsset | null) => void;
  setBoneMapEntry: (bone: BoneName, targetBone: string) => void;

  setBrowserWebcamEnabled: (enabled: boolean) => void;
  setBrowserWebcamError: (err: string | null) => void;

  checkBackendHealth: () => Promise<boolean>;
  startLiveCapture: (cameraId: string, width: number, height: number, fps: number) => Promise<void>;
  stopLiveCapture: () => Promise<void>;
  calibrateSession: (referenceFrame?: MotionFrame | null) => Promise<{ ok: boolean; message: string }>;
  clearCalibration: () => void;
  startLiveRecording: () => Promise<void>;
  stopLiveRecording: () => Promise<string | null>;

  startPreviewRecording: () => void;
  appendPreviewCapturedFrame: (frame: MotionFrame) => void;
  stopPreviewRecording: () => void;
  clearPreviewCapturedFrames: () => void;
  resetSessionState: () => void;
}

export function hasLiveCapability(
  state: Pick<StudioState, 'backendStatus' | 'backendCapabilities'>,
  capability: Exclude<keyof HealthResponse['capabilities'], 'exporters'>,
): boolean {
  return state.backendStatus === 'connected' && state.backendCapabilities?.[capability] === true;
}

export function canCaptureLive(state: StudioState): boolean {
  return hasLiveCapability(state, 'webcam') && hasLiveCapability(state, 'pose_landmarker');
}

export const useStudioStore = create<StudioState>((set, get) => ({
  activePage: 'live-capture',
  mode: 'preview',
  backendStatus: 'disconnected',
  backendVersion: null,
  backendCapabilities: null,
  backendError: null,
  availableDevices: [],

  sidebarCollapsed: false,
  rightPanelOpen: true,
  timelineExpanded: true,
  fullscreenTarget: 'none',

  bodyTracking: true,
  handTracking: true,
  faceTracking: false,
  motionSmoothing: 0.65,
  confidenceThreshold: 0.55,
  showJoints: true,
  showSkeleton: true,
  showFloorGrid: true,
  showAxes: true,
  showJointLabels: false,
  poseFilterView: 'filtered',
  wireframe: false,
  mirrorDisplay: true,
  trackingQuality: 'balanced',
  cameraPreset: 'perspective',
  cameraResetNonce: 0,
  selectedJointId: 13,
  isCalibrated: false,
  calibratedAt: null,
  calibrationOffset: null,

  selectedAvatarId: 'vanguard-mk4',
  avatarScale: 1.0,
  avatarPrimaryColor: null,
  studioLightIntensity: 1.0,
  restPoseMode: 'a-pose',
  showRestPoseOverride: false,
  customGlb: null,
  boneMapping: {},

  browserWebcamEnabled: false,
  browserWebcamError: null,

  liveSessionId: null,
  liveCaptureActive: false,
  liveRecordingActive: false,
  liveRecordingId: null,
  liveRecordingStartMs: null,
  liveTrackingState: 'idle',
  liveLatestFrame: null,
  liveMetrics: null,
  liveError: null,

  previewRecordingActive: false,
  previewRecordingStartMs: null,
  previewCapturedFrames: [],

  setPage: (page) => set({ activePage: page, fullscreenTarget: 'none' }),

  setMode: async (mode) => {
    const state = get();
    if (mode === state.mode) return;

    // Stop active live session before leaving Live AI mode
    if (state.liveCaptureActive) {
      await state.stopLiveCapture();
    }

    // Clear incompatible playback state across mode boundaries
    usePlaybackStore.getState().clearActiveRecording();
    poseSocket.disconnect();

    set({
      mode,
      browserWebcamEnabled: false,
      browserWebcamError: null,
      liveSessionId: null,
      liveCaptureActive: false,
      liveRecordingActive: false,
      liveRecordingId: null,
      liveRecordingStartMs: null,
      liveTrackingState: 'idle',
      liveLatestFrame: null,
      liveMetrics: null,
      liveError: null,
      previewRecordingActive: false,
      previewRecordingStartMs: null,
      previewCapturedFrames: [],
      isCalibrated: false,
      calibratedAt: null,
      calibrationOffset: null,
    });

    if (mode === 'live') {
      usePlaybackStore.getState().setPlaying(false);
      await get().checkBackendHealth();
    }
  },

  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
  setTimelineExpanded: (timelineExpanded) => set({ timelineExpanded }),
  setFullscreenTarget: (fullscreenTarget) => set({ fullscreenTarget }),
  setCameraPreset: (cameraPreset) => set({ cameraPreset, cameraResetNonce: get().cameraResetNonce + 1 }),
  triggerCameraReset: () => set({ cameraPreset: 'perspective', cameraResetNonce: get().cameraResetNonce + 1 }),
  setSelectedJointId: (selectedJointId) => set({ selectedJointId }),

  setTrackingControl: (key, value) => {
    set({ [key]: value } as Partial<StudioState>);
    const state = get();
    if (
      state.mode === 'live' &&
      hasLiveCapability(state, 'settings') &&
      (key === 'motionSmoothing' ||
        key === 'confidenceThreshold' ||
        key === 'trackingQuality' ||
        key === 'bodyTracking' ||
        key === 'handTracking' ||
        key === 'faceTracking')
    ) {
      void apiClient
        .patchBackendSettings({ [key]: value })
        .catch(() => {
          // Backend may not support live hot-patching of every preference yet
        });
    }
  },

  setAvatarConfig: (key, value) => set({ [key]: value } as Partial<StudioState>),
  setCustomGlb: (customGlb) =>
    set({
      customGlb,
      boneMapping: customGlb?.mappedBones ?? {},
      selectedAvatarId: customGlb && customGlb.isCompatibleRig ? 'custom-glb' : get().selectedAvatarId,
    }),
  setBoneMapEntry: (bone, targetBone) =>
    set((s) => ({
      boneMapping: { ...s.boneMapping, [bone]: targetBone },
    })),

  setBrowserWebcamEnabled: (browserWebcamEnabled) => set({ browserWebcamEnabled }),
  setBrowserWebcamError: (browserWebcamError) => set({ browserWebcamError }),

  checkBackendHealth: async () => {
    set({ backendStatus: 'checking', backendError: null });
    try {
      const health = await apiClient.getHealth();
      let devices: CaptureDevice[] = [];
      if (health.capabilities.webcam) {
        try {
          devices = await apiClient.getDevices();
        } catch {
          devices = [];
        }
      }
      set({
        backendStatus: 'connected',
        backendVersion: health.version,
        backendCapabilities: health.capabilities,
        backendError: null,
        availableDevices: devices,
      });
      return true;
    } catch (err) {
      const msg =
        err instanceof BackendApiError
          ? err.message
          : 'Python FastAPI backend is offline or unreachable at configured URL.';
      set({
        backendStatus: 'disconnected',
        backendVersion: null,
        backendCapabilities: null,
        backendError: msg,
        availableDevices: [],
        liveCaptureActive: false,
        liveRecordingActive: false,
        liveSessionId: null,
        liveLatestFrame: null,
        liveMetrics: null,
      });
      return false;
    }
  },

  startLiveCapture: async (cameraId, width, height, fps) => {
    const state = get();
    if (state.mode !== 'live' || !canCaptureLive(state)) {
      set({ liveError: 'Live capture requires an API with camera and pose streaming support.' });
      return;
    }
    set({ liveTrackingState: 'starting', liveError: null, liveLatestFrame: null, liveMetrics: null });
    try {
      const res = await apiClient.startCapture({
        camera_id: cameraId,
        width,
        height,
        target_fps: fps,
      });
      set({
        liveSessionId: res.session_id,
        liveCaptureActive: true,
        liveTrackingState: 'starting',
      });

      poseSocket.connect(apiClient.getBaseUrl(), res.session_id, {
        onPose: (pkt: WsPoseMessage) => {
          if (pkt.tracking === 'no_person' || pkt.tracking === 'stale') {
            set({
              liveLatestFrame: null,
              liveTrackingState: pkt.tracking,
            });
            return;
          }

          const angles = computeJointAngles(pkt.landmarks);
          const confVals = pkt.landmarks.filter((l) => l.valid).map((l) => l.confidence);
          const confAvg =
            confVals.length > 0 ? confVals.reduce((a, b) => a + b, 0) / confVals.length : 0;

          const hipLm = pkt.landmarks[23]?.world;
          const rHipLm = pkt.landmarks[24]?.world;
          const rootPos: [number, number, number] =
            hipLm && rHipLm
              ? [(hipLm[0] + rHipLm[0]) * 0.5, (hipLm[1] + rHipLm[1]) * 0.5, (hipLm[2] + rHipLm[2]) * 0.5]
              : [0, 0.91, 0];

          const frame: MotionFrame = {
            seq: pkt.seq,
            t_ms: pkt.t_ms,
            source: 'live',
            tracking: pkt.tracking,
            coordinate_system: 'RH_Y_UP_HIP_RELATIVE',
            root_position: rootPos,
            landmarks: pkt.landmarks,
            rotations: pkt.rotations as MotionFrame['rotations'],
            joint_angles_deg: angles,
            metrics: {
              inference_ms: pkt.metrics.inference_ms,
              confidence_avg: Math.round(confAvg * 1000) / 1000,
            },
          };

          set({
            liveLatestFrame: frame,
            liveTrackingState: pkt.tracking,
            liveError: null,
          });
        },
        onStatus: (wsState, message) => {
          const shouldClearPose =
            wsState === 'stale' || wsState === 'stopped' || wsState === 'error' || wsState === 'no_person';
          set((prev) => ({
            liveTrackingState: wsState as TrackingState,
            liveLatestFrame: shouldClearPose ? null : prev.liveLatestFrame,
            liveMetrics: wsState === 'stopped' || wsState === 'error' ? null : prev.liveMetrics,
            liveError: wsState === 'error' ? message ?? 'Stream error' : prev.liveError,
          }));
        },
        onError: (_code, message) => {
          set({
            liveTrackingState: 'error',
            liveLatestFrame: null,
            liveMetrics: null,
            liveError: message,
          });
        },
        onClose: () => {
          set({
            liveCaptureActive: false,
            liveRecordingActive: false,
            liveRecordingId: null,
            liveRecordingStartMs: null,
            liveSessionId: null,
            liveLatestFrame: null,
            liveMetrics: null,
            liveTrackingState: 'stopped',
          });
        },
      });
    } catch (err) {
      set({
        liveCaptureActive: false,
        liveSessionId: null,
        liveLatestFrame: null,
        liveMetrics: null,
        liveTrackingState: 'error',
        liveError: err instanceof Error ? err.message : 'Failed to start capture session',
      });
    }
  },

  stopLiveCapture: async () => {
    const sessionId = get().liveSessionId;
    poseSocket.disconnect();
    if (sessionId) {
      try {
        await apiClient.stopCapture(sessionId);
      } catch {
        // Ignore stop errors if backend already went down
      }
    }
    set({
      liveCaptureActive: false,
      liveRecordingActive: false,
      liveRecordingId: null,
      liveRecordingStartMs: null,
      liveSessionId: null,
      liveLatestFrame: null,
      liveMetrics: null,
      liveTrackingState: 'stopped',
    });
  },

  calibrateSession: async (referenceFrame) => {
    const state = get();
    const { mode, liveSessionId, liveCaptureActive } = state;
    if (mode === 'preview') {
      if (!referenceFrame) {
        return { ok: false, message: 'No preview frame available to calibrate.' };
      }
      const hipsQ = new THREE.Quaternion(...(referenceFrame.rotations.hips ?? [0, 0, 0, 1]));
      const invQ = hipsQ.clone().invert().normalize();
      const rootOffset: Vec3Tuple = [
        referenceFrame.root_position[0],
        referenceFrame.root_position[1] - 0.91,
        referenceFrame.root_position[2],
      ];
      const now = new Date().toISOString();
      set({
        isCalibrated: true,
        calibratedAt: now,
        calibrationOffset: {
          rootOffset,
          invHipsQuat: [invQ.x, invQ.y, invQ.z, invQ.w],
        },
      });
      return { ok: true, message: 'Calibrated neutral root & pelvis orientation from current frame.' };
    }

    if (!hasLiveCapability(state, 'calibration')) {
      return { ok: false, message: 'Live calibration is unavailable.' };
    }
    if (!liveCaptureActive || !liveSessionId) {
      return { ok: false, message: 'Start an active Live AI capture session before calibrating.' };
    }
    try {
      const res = await apiClient.calibrateCapture(liveSessionId);
      set({ isCalibrated: res.calibrated, calibratedAt: res.timestamp });
      return {
        ok: res.calibrated,
        message: res.message ?? `Calibrated (${res.visible_joints} visible joints).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Calibration failed',
      };
    }
  },

  clearCalibration: () => set({ isCalibrated: false, calibratedAt: null, calibrationOffset: null }),

  startLiveRecording: async () => {
    const state = get();
    const sessionId = state.liveSessionId;
    if (!sessionId || !hasLiveCapability(state, 'recordings')) return;
    try {
      const res = await apiClient.startRecording(sessionId);
      set({
        liveRecordingActive: true,
        liveRecordingId: res.recording_id,
        liveRecordingStartMs: Date.now(),
      });
    } catch (err) {
      set({ liveError: err instanceof Error ? err.message : 'Failed to start recording' });
    }
  },

  stopLiveRecording: async () => {
    const sessionId = get().liveSessionId;
    if (!sessionId) return null;
    try {
      const meta = await apiClient.stopRecording(sessionId);
      set({
        liveRecordingActive: false,
        liveRecordingId: null,
        liveRecordingStartMs: null,
      });
      return meta.id;
    } catch (err) {
      set({
        liveRecordingActive: false,
        liveError: err instanceof Error ? err.message : 'Failed to finalize recording',
      });
      return null;
    }
  },

  startPreviewRecording: () =>
    set({
      previewRecordingActive: true,
      previewRecordingStartMs: Date.now(),
      previewCapturedFrames: [],
    }),

  appendPreviewCapturedFrame: (frame) =>
    set((s) => {
      if (!s.previewRecordingActive) return s;
      // Avoid duplicate captures of the exact same frame seq back-to-back while paused
      const prev = s.previewCapturedFrames[s.previewCapturedFrames.length - 1];
      if (prev && prev.seq === frame.seq && s.previewCapturedFrames.length > 0 && !usePlaybackStore.getState().isPlaying) {
        return s;
      }
      const nextIdx = s.previewCapturedFrames.length;
      const dtMs = 1000 / Math.max(1, usePlaybackStore.getState().fps);
      const normalizedFrame: MotionFrame = {
        ...frame,
        seq: nextIdx,
        t_ms: Math.round(nextIdx * dtMs),
      };
      // Cap preview buffer safely at 1800 frames (60s @ 30fps)
      if (nextIdx >= 1800) {
        return { previewRecordingActive: false };
      }
      return {
        previewCapturedFrames: [...s.previewCapturedFrames, normalizedFrame],
      };
    }),

  stopPreviewRecording: () =>
    set({
      previewRecordingActive: false,
      previewRecordingStartMs: null,
    }),

  clearPreviewCapturedFrames: () =>
    set({
      previewRecordingActive: false,
      previewRecordingStartMs: null,
      previewCapturedFrames: [],
    }),

  resetSessionState: () =>
    set({
      isCalibrated: false,
      calibratedAt: null,
      calibrationOffset: null,
      liveLatestFrame: null,
      liveMetrics: null,
      liveError: null,
      previewRecordingActive: false,
      previewRecordingStartMs: null,
      previewCapturedFrames: [],
    }),
}));
