import { apiClient, BackendApiError, MotionForgeApiClient } from './apiClient.ts';
import { poseSocket } from './poseSocket.ts';
import { canStartTracking, isTrackingConfig, supportsLive } from './trackingValidation.ts';
import { defaultTracking } from '../types/tracking.ts';
import type { StudioState } from '../stores/useStudioStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import type { LivePose, Metrics, RuntimePatch, TrackingConfig, TrackingStatus } from '../types/tracking';

export const liveFrames = {
  pose: null as LivePose | null, renderFps: null as number | null, updateMs: null as number | null,
  renderedAt: 0, receivedAt: 0, renderListeners: new Set<() => void>(),
};
function setPose(pose: LivePose | null) {
  if (liveFrames.pose === pose) return;
  liveFrames.pose = pose;
  liveFrames.receivedAt = performance.now();
  liveFrames.renderListeners.forEach((invalidate) => invalidate());
}
let received = 0;
let sampledAt = 0;
let healthCheck: AbortController | undefined;
type BrowserSession = { id: string; client: MotionForgeApiClient };
let owner: BrowserSession | null = null;
let pendingStart: BrowserSession | null = null;
let revision = 0;
const message = (error: unknown) => error instanceof Error ? error.message : 'The backend request failed.';
const active = (snapshot: TrackingStatus) => snapshot.state === 'STARTING' || snapshot.state === 'RUNNING' || snapshot.state === 'STOPPING';
const errCode = (error: unknown) => error instanceof BackendApiError ? error.code : '';

export function cancelLiveChecks(): void {
  healthCheck?.abort();
}
export function releaseOwnedCamera(): void {
  const session = owner ?? pendingStart;
  if (session) void session.client.stopCapture(session.id, true).catch(() => {});
}
export function appendSample(samples: Metrics[], sample: Metrics): Metrics[] {
  return [...samples.slice(-59), sample];
}

export function liveCaptureActions(set: (patch: Partial<StudioState>) => void, get: () => StudioState) {
  const saved = useSettingsStore.getState().liveDefaults;
  const clearPose = () => {
    setPose(null);
    if (get().liveSample !== null) set({ liveSample: null });
  };
  const detach = () => {
    poseSocket.disconnect();
    clearPose();
    received = 0;
    set({ liveSessionId: null, liveCaptureActive: false, liveMetrics: null, liveHistory: [] });
  };
  const apply = (snapshot: TrackingStatus) => {
    set({ liveSnapshot: snapshot });
    if (!owner) return;
    if (snapshot.session_id !== owner.id || !active(snapshot)) {
      const replaced = snapshot.session_id !== owner.id;
      owner = null;
      detach();
      set({ liveConnection: replaced ? 'expired' : snapshot.state === 'ERROR' ? 'failed' : 'disconnected',
        liveTrackingState: snapshot.state === 'ERROR' || replaced ? 'error' : 'stopped',
        ...(snapshot.error || replaced ? { liveError: snapshot.error?.message ?? 'The capture session expired or was replaced.' } : {}) });
      return;
    }
    set({ liveCaptureActive: snapshot.state !== 'STOPPING', liveSessionId: owner.id,
      isCalibrated: snapshot.calibration?.calibrated ?? false, calibratedAt: snapshot.calibration?.timestamp ?? null });
  };
  const connect = (raw: boolean) => {
    if (!owner) return;
    const id = owner.id;
    clearPose();
    poseSocket.connect(owner.client.getBaseUrl(), id, {
      onState: (liveConnection) => {
        if (owner?.id !== id) return;
        set({ liveConnection });
        if (liveConnection !== 'connected') clearPose();
      },
      onStale: () => {
        if (owner?.id !== id) return;
        clearPose();
        set({ liveTrackingState: 'stale' });
      },
      onMessage: (packet) => {
        if (owner?.id !== id) return;
        if (packet.type === 'pose') {
          received++;
          if (packet.tracking === 'no_person' || packet.tracking === 'stale') clearPose();
          else setPose(packet);
          if (get().liveTrackingState !== packet.tracking) set({ liveTrackingState: packet.tracking });
        } else if (packet.type === 'status') {
          set({ liveTrackingState: packet.state });
          if (packet.state !== 'tracked' && packet.state !== 'low_confidence') clearPose();
        } else {
          clearPose();
          set({ liveError: packet.message });
        }
      },
    }, raw, get().liveHealth?.engine?.features.includes('compact_pose'));
  };
  return {
    liveHealth: null, liveSnapshot: null, liveSessionId: null, liveCaptureActive: false,
    liveConfig: isTrackingConfig(saved) ? saved : defaultTracking, liveSample: null, liveHistory: [], liveMetrics: null, liveBusy: null,
    liveConnection: 'disconnected' as const, liveTrackingState: 'idle' as const, liveError: null, liveRaw: false,
    setLiveDefaults: (value: Partial<TrackingConfig>) => {
      const liveConfig = { ...get().liveConfig, ...value };
      useSettingsStore.getState().updateSetting('liveDefaults', liveConfig);
      set({ liveConfig });
    },
    setLiveRaw: (value: boolean) => { set({ liveRaw: value }); if (owner && !get().liveBusy) connect(value); },
    reconnectLive: () => { if (owner && !get().liveBusy) connect(get().liveRaw); },
    closeLiveTransport: () => { poseSocket.disconnect(); clearPose(); },
    checkBackendHealth: async (): Promise<boolean> => {
      healthCheck?.abort();
      const controller = healthCheck = new AbortController();
      const base = apiClient.getBaseUrl();
      const current = () => !controller.signal.aborted && base === apiClient.getBaseUrl();
      if (get().backendStatus !== 'connected') set({ backendStatus: 'checking' });
      try {
        const health = await apiClient.getHealth(controller.signal);
        if (!current()) return false;
        set({ backendStatus: 'connected', backendVersion: health.version, liveHealth: health,
          backendCapabilities: health.capabilities, backendError: null });
        if (supportsLive(health) && health.capabilities.camera_discovery && get().mode === 'live') {
          try {
            const devices = await apiClient.getDevices(controller.signal);
            if (current()) {
              const config = get().liveConfig;
              set({ availableDevices: devices });
              if (devices.length && !devices.some(({ id }) => Number(id) === config.camera_index)) {
                set({ liveConfig: { ...config, camera_index: Number(devices[0].id) } });
              }
            }
          } catch (error) {
            if (current()) set({ backendError: message(error), availableDevices: [] });
          }
        } else set({ availableDevices: [] });
        return current();
      } catch (error) {
        if (current()) {
          set({ backendStatus: 'disconnected', backendVersion: null, liveHealth: null, backendCapabilities: null,
            backendError: message(error), availableDevices: [] });
          clearPose();
        }
        return false;
      }
    },
    pollLive: async (signal: AbortSignal) => {
      if (get().mode !== 'live' || get().liveBusy || !supportsLive(get().liveHealth)) return;
      const version = revision;
      const client = (owner ?? pendingStart)?.client ?? new MotionForgeApiClient(apiClient.getBaseUrl());
      const current = () => !signal.aborted && get().mode === 'live' && revision === version &&
        client.getBaseUrl() === apiClient.getBaseUrl() && !get().liveBusy;
      try {
        const snapshot = await client.getTrackingStatus(signal);
        if (!current()) return;
        if (pendingStart) {
          if (snapshot.session_id === pendingStart.id) {
            owner = pendingStart;
            sampledAt = performance.now();
          }
          pendingStart = null;
          set({ liveError: null });
          apply(snapshot);
          if (owner && snapshot.state !== 'STOPPING') connect(get().liveRaw);
        } else {
          apply(snapshot);
        }
        if (!owner || snapshot.state !== 'RUNNING') return;
        const metrics = snapshot.metrics;
        const now = performance.now();
        const ws = sampledAt && now > sampledAt ? received * 1000 / (now - sampledAt) : null;
        sampledAt = now;
        received = 0;
        const pose = liveFrames.pose;
        const groups = [pose?.body, pose?.hands.left?.landmarks, pose?.hands.right?.landmarks];
        const joints = groups.flatMap((group) => group ?? []);
        const rendering = now - liveFrames.renderedAt < 1500;
        const liveMetrics = { ...metrics, receive_fps: ws, render_fps: rendering ? liveFrames.renderFps : null,
          browser_update_ms: rendering && pose ? liveFrames.updateMs : null,
          body_count: groups[0]?.length ?? 0, left_count: groups[1]?.length ?? 0, right_count: groups[2]?.length ?? 0,
          canonical_body_count: groups[0]?.filter((j) => j.valid && j.canonical).length ?? 0,
          canonical_count: joints.filter((j) => j.valid && j.canonical).length,
          stabilized_count: joints.filter((j) => j.valid && j.stabilized).length,
          session_seconds: snapshot.started_at ? Math.max(0, (Date.now() - Date.parse(snapshot.started_at)) / 1000) : null };
        set({ liveMetrics, liveSample: pose, liveHistory: appendSample(get().liveHistory, liveMetrics) });
      } catch (error) {
        if (current()) {
          clearPose();
          set({ liveTrackingState: 'stale', liveError: message(error), liveMetrics: null });
        }
      }
    },
    startLiveCapture: async () => {
      const s = get();
      if (s.mode !== 'live' || s.liveBusy || owner || pendingStart || s.backendStatus !== 'connected' ||
          !canStartTracking(s.liveHealth, s.liveSnapshot)) return;
      const id = globalThis.crypto.randomUUID();
      const client = new MotionForgeApiClient(apiClient.getBaseUrl());
      pendingStart = { id, client };
      revision++;
      set({ liveBusy: 'Starting camera', liveTrackingState: 'starting', liveError: null });
      try {
        let snapshot: TrackingStatus;
        try {
          snapshot = await client.startCapture(id, s.liveConfig);
        } catch (error) {
          if (!['TIMEOUT', 'BACKEND_UNREACHABLE'].includes(errCode(error))) throw error;
          snapshot = await client.getTrackingStatus();
          if (snapshot.session_id !== id) throw error;
        }
        if (snapshot.session_id !== id) throw new Error('The camera belongs to another session.');
        owner = { id, client };
        pendingStart = null;
        apply(snapshot);
        sampledAt = performance.now();
        connect(get().liveRaw);
      } catch (error) {
        if (!['TIMEOUT', 'BACKEND_UNREACHABLE'].includes(errCode(error))) pendingStart = null;
        set({ liveTrackingState: 'error', liveError: message(error) });
      } finally {
        set({ liveBusy: null });
      }
    },
    stopLiveCapture: async (): Promise<boolean> => {
      if (get().liveBusy) return false;
      const session = owner ?? pendingStart;
      if (!session) return true;
      const { id, client } = session;
      revision++;
      poseSocket.disconnect();
      clearPose();
      set({ liveBusy: 'Stopping camera', liveError: null, liveConnection: 'disconnected', liveCaptureActive: false });
      try {
        let snapshot = await client.stopCapture(id);
        for (let i = 0; snapshot.session_id === id && active(snapshot) && i < 35; i++) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          snapshot = await client.getTrackingStatus();
        }
        if (active(snapshot) && snapshot.session_id === id) throw new Error('Camera release is still pending. Retry Stop Capture.');
        pendingStart = null;
        apply(snapshot);
        return !owner;
      } catch (error) {
        if (errCode(error) === 'SESSION_NOT_FOUND') {
          owner = null;
          pendingStart = null;
          detach();
          set({ liveConnection: 'expired' });
          return true;
        }
        set({ liveError: message(error), liveCaptureActive: Boolean(owner) });
        if (owner?.id === id) connect(get().liveRaw);
        return false;
      } finally {
        set({ liveBusy: null });
      }
    },
    patchLive: async (patch: RuntimePatch) => {
      if (get().liveBusy) return;
      if (!owner) {
        const current = get().liveConfig;
        get().setLiveDefaults({ ...patch, preview: { ...current.preview, ...patch.preview } });
        return;
      }
      revision++;
      set({ liveBusy: 'Applying settings', liveError: null });
      try {
        const snapshot = await owner.client.patchTracking(owner.id, patch);
        apply(snapshot);
        if (snapshot.configuration) get().setLiveDefaults({
          ...patch, preview: snapshot.configuration.preview,
        });
      } catch (error) {
        set({ liveError: message(error) });
      } finally {
        set({ liveBusy: null });
      }
    },
    resetLive: async () => {
      if (!owner || get().liveBusy) return;
      revision++;
      set({ liveBusy: 'Resetting tracking', liveError: null });
      try {
        const snapshot = await owner.client.resetTracking(owner.id);
        clearPose();
        apply(snapshot);
      } catch (error) {
        set({ liveError: message(error) });
      } finally {
        set({ liveBusy: null });
      }
    },
    calibrateLive: async (): Promise<{ ok: boolean; message: string }> => {
      if (!owner || get().liveBusy) return { ok: false, message: 'Start tracking and wait for the camera.' };
      revision++;
      set({ liveBusy: 'Calibrating', liveError: null });
      try {
        const result = await owner.client.calibrateCapture(owner.id);
        set({ isCalibrated: result.calibrated, calibratedAt: result.timestamp });
        return { ok: result.calibrated, message: result.message ?? `Calibrated (${result.visible_joints} visible joints).` };
      } catch (error) {
        set({ liveError: message(error) });
        return { ok: false, message: message(error) };
      } finally {
        set({ liveBusy: null });
      }
    },
  };
}
