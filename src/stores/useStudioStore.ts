import * as THREE from 'three';
import { create } from 'zustand';
import type { CaptureDevice, HealthResponse } from '@/src/types/api';
import type { AvatarStyleId, CustomGlbAsset, RestPoseMode } from '@/src/types/avatar';
import type { BoneName, MotionFrame, QuaternionTuple, Vec3Tuple } from '@/src/types/motion';
import type { AppPage, BackendStatus, CameraPreset, StudioMode, TrackingState } from '@/src/types/studio';
import type { Connection, LivePose, Metrics, Namespace, PoseView, RuntimePatch, TrackingConfig, TrackingStatus } from '@/src/types/tracking';
import { apiClient } from '@/src/services/apiClient';
import { cancelLiveChecks, liveCaptureActions } from '@/src/services/liveCapture';
import { canStartTracking } from '@/src/services/trackingValidation';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';

export interface CalibrationOffset {
  rootOffset: Vec3Tuple;
  invHipsQuat: QuaternionTuple;
}

export interface StudioState {
  activePage: AppPage;
  mode: StudioMode;
  avatarMode: boolean;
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
  poseFilterView: PoseView;
  liveNamespace: Namespace;
  showLiveHands: boolean;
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
  liveHealth: HealthResponse | null;
  liveSnapshot: TrackingStatus | null;
  liveConfig: TrackingConfig;
  liveSample: LivePose | null;
  liveMetrics: Metrics | null;
  liveHistory: Metrics[];
  liveBusy: string | null;
  liveConnection: Connection;
  liveRaw: boolean;
  liveError: string | null;

  // Preview recording state (captures selected interval only)
  previewRecordingActive: boolean;
  previewRecordingStartMs: number | null;
  previewCapturedFrames: MotionFrame[];

  // Actions
  setPage: (page: AppPage) => void;
  setMode: (mode: StudioMode) => Promise<void>;
  setAvatarMode: (enabled: boolean) => void;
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
      | 'liveNamespace'
      | 'showLiveHands'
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
  startLiveCapture: () => Promise<void>;
  stopLiveCapture: () => Promise<boolean>;
  pollLive: (signal: AbortSignal) => Promise<void>;
  closeLiveTransport: () => void;
  setLiveDefaults: (patch: Partial<TrackingConfig>) => void;
  patchLive: (patch: RuntimePatch) => Promise<void>;
  resetLive: () => Promise<void>;
  calibrateLive: () => Promise<{ ok: boolean; message: string }>;
  setLiveRaw: (raw: boolean) => void;
  reconnectLive: () => void;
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
  return state.backendStatus === 'connected' && canStartTracking(state.liveHealth, state.liveSnapshot);
}

export const useStudioStore = create<StudioState>((set, get) => ({
  activePage: 'live-capture',
  mode: 'preview',
  avatarMode: false,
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
  liveNamespace: 'body',
  showLiveHands: true,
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

  ...liveCaptureActions(set, get),
  liveRecordingActive: false,
  liveRecordingId: null,
  liveRecordingStartMs: null,

  previewRecordingActive: false,
  previewRecordingStartMs: null,
  previewCapturedFrames: [],

  setPage: (page) => set({ activePage: page, fullscreenTarget: 'none' }),
  setAvatarMode: (enabled) => set({ avatarMode: enabled, activePage: 'avatar-studio', fullscreenTarget: 'none' }),

  setMode: async (mode) => {
    const state = get();
    if (mode === state.mode || state.liveBusy) return;
    if (state.mode === 'live' && !(await state.stopLiveCapture())) return;
    cancelLiveChecks();
    usePlaybackStore.getState().clearActiveRecording();
    set({
      mode,
      poseFilterView: 'filtered',
      browserWebcamEnabled: false,
      browserWebcamError: null,
      liveRecordingActive: false,
      liveRecordingId: null,
      liveRecordingStartMs: null,
      liveTrackingState: 'idle',
      liveSnapshot: null,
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
      // App-level polling outlives workspace navigation.
    }
  },

  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
  setTimelineExpanded: (timelineExpanded) => set({ timelineExpanded }),
  setFullscreenTarget: (fullscreenTarget) => set({ fullscreenTarget }),
  setCameraPreset: (cameraPreset) => set({ cameraPreset, cameraResetNonce: get().cameraResetNonce + 1 }),
  triggerCameraReset: () => set({ cameraPreset: 'perspective', cameraResetNonce: get().cameraResetNonce + 1 }),
  setSelectedJointId: (selectedJointId) => set({ selectedJointId }),

  setTrackingControl: (key, value) => set({ [key]: value } as Partial<StudioState>),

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

    return state.calibrateLive();
  },

  clearCalibration: () => {
    if (get().mode === 'live') void get().resetLive();
    else set({ isCalibrated: false, calibratedAt: null, calibrationOffset: null });
  },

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

  resetSessionState: () => {
    if (get().mode === 'live') {
      void get().resetLive();
      return;
    }
    set({
      isCalibrated: false, calibratedAt: null, calibrationOffset: null,
      previewRecordingActive: false, previewRecordingStartMs: null, previewCapturedFrames: [],
    });
  },
}));
