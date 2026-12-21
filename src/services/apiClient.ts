import type {
  ApiError,
  CalibrationResponse,
  CaptureDevice,
  ExportJobResponse,
  ExportRequest,
  HealthResponse,
  RecordStartResponse,
  RecordingMetadata,
  SystemMetricsResponse,
  VideoJobResponse,
} from '@/src/types/api';
import type { MotionFrame } from '@/src/types/motion';
import type { Metrics, RuntimePatch, TrackingConfig, TrackingStatus } from '@/src/types/tracking';
import { isCalibration, isCameras, isHealth, isMetrics, isTrackingStatus } from './trackingValidation';

export class BackendApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'BackendApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getDefaultBackendUrl(): string {
  const envUrl = import.meta.env?.VITE_API_URL as string | undefined;
  return (envUrl && envUrl.trim()) || 'http://127.0.0.1:8000';
}

export function backendEndpoint(base: string, path: string): URL {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new BackendApiError(0, 'INVALID_BACKEND_URL', 'Enter a local HTTP backend origin.');
  }
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new BackendApiError(0, 'INVALID_BACKEND_URL', 'Use a loopback HTTP origin with no path, query, or credentials.');
  }
  return new URL(path, url);
}

export class MotionForgeApiClient {
  private baseUrl: string;

  constructor(baseUrl?: string) {
    this.baseUrl = (baseUrl ?? getDefaultBackendUrl()).replace(/\/+$/, '');
  }

  public setBaseUrl(url: string): void {
    this.baseUrl = url.trim().replace(/\/+$/, '');
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private async request<T>(path: string, init?: RequestInit, timeoutMs = 4500, validate?: (value: unknown) => value is T): Promise<T> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
    try {
      const headers = new Headers(init?.headers);
      if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const response = await fetch(backendEndpoint(this.baseUrl, path), {
        ...init,
        headers, signal, redirect: 'error', credentials: 'omit', cache: 'no-store',
      });

      if (!response.ok) {
        let parsed: ApiError | null = null;
        try {
          parsed = (await response.json()) as ApiError;
        } catch {
          parsed = null;
        }
        throw new BackendApiError(
          response.status,
          typeof parsed?.code === 'string' ? parsed.code : `HTTP_${response.status}`,
          typeof parsed?.message === 'string' ? parsed.message : `Backend request failed (${response.status})`,
          parsed?.details
        );
      }

      if (response.status === 204) {
        return undefined as T;
      }

      const value: unknown = await response.json().catch(() => null);
      if (validate && !validate(value)) throw new BackendApiError(502, 'INVALID_RESPONSE', 'Unexpected response from the Python backend.');
      return value as T;
    } catch (err) {
      if (err instanceof BackendApiError) {
        throw err;
      }
      if (init?.signal?.aborted) throw new BackendApiError(0, 'CANCELLED', 'Backend request cancelled');
      if (timeout.aborted) {
        throw new BackendApiError(504, 'TIMEOUT', 'Backend request timed out');
      }
      throw new BackendApiError(
        0,
        'BACKEND_UNREACHABLE',
        err instanceof Error ? err.message : 'Unable to reach Python backend'
      );
    }
  }

  public getHealth(signal?: AbortSignal): Promise<HealthResponse> {
    return this.request('/api/health', { signal }, 2500, isHealth);
  }

  public getDevices(signal?: AbortSignal): Promise<CaptureDevice[]> {
    return this.request('/api/cameras', { signal }, 4500, isCameras);
  }

  public startCapture(sessionId: string, configuration: TrackingConfig): Promise<TrackingStatus> {
    return this.request(`/api/tracking/start?session_id=${encodeURIComponent(sessionId)}`,
      { method: 'POST', body: JSON.stringify(configuration) }, 4500, isTrackingStatus);
  }

  public stopCapture(sessionId: string, keepalive = false): Promise<TrackingStatus> {
    return this.request('/api/tracking/stop',
      { method: 'POST', body: JSON.stringify({ session_id: sessionId }), keepalive }, 4500, isTrackingStatus);
  }

  public getTrackingStatus(signal?: AbortSignal): Promise<TrackingStatus> {
    return this.request('/api/tracking/status', { signal }, 4500, isTrackingStatus);
  }

  public patchTracking(sessionId: string, settings: RuntimePatch): Promise<TrackingStatus> {
    return this.request(`/api/tracking/config?session_id=${encodeURIComponent(sessionId)}`,
      { method: 'PATCH', body: JSON.stringify(settings) }, 4500, isTrackingStatus);
  }

  public resetTracking(sessionId: string): Promise<TrackingStatus> {
    return this.request('/api/tracking/reset', { method: 'POST', body: JSON.stringify({ session_id: sessionId }) }, 4500, isTrackingStatus);
  }

  public getTrackingMetrics(sessionId: string, signal?: AbortSignal): Promise<Metrics> {
    return this.request(`/api/tracking/metrics?session_id=${encodeURIComponent(sessionId)}`, { signal }, 4500, isMetrics);
  }

  public getCapturePreviewUrl(sessionId: string): string {
    return backendEndpoint(this.baseUrl, `/api/capture/${encodeURIComponent(sessionId)}/preview`).href;
  }

  public mountCapturePreview(image: Pick<HTMLImageElement, 'src' | 'removeAttribute'>, sessionId: string): () => void {
    image.src = this.getCapturePreviewUrl(sessionId);
    return () => image.removeAttribute('src');
  }

  public calibrateCapture(sessionId: string): Promise<CalibrationResponse> {
    return this.request('/api/tracking/calibrate', { method: 'POST', body: JSON.stringify({ session_id: sessionId }) }, 4500, isCalibration);
  }

  public startRecording(sessionId: string): Promise<RecordStartResponse> {
    return this.request<RecordStartResponse>(`/api/capture/${encodeURIComponent(sessionId)}/record/start`, {
      method: 'POST',
    });
  }

  public stopRecording(sessionId: string): Promise<RecordingMetadata> {
    return this.request<RecordingMetadata>(`/api/capture/${encodeURIComponent(sessionId)}/record/stop`, {
      method: 'POST',
    });
  }

  public processVideo(file: File): Promise<{ job_id: string }> {
    const form = new FormData();
    form.append('file', file);
    return this.request<{ job_id: string }>(
      '/api/video/process',
      {
        method: 'POST',
        body: form,
      },
      15000
    );
  }

  public getJob(jobId: string): Promise<VideoJobResponse> {
    return this.request<VideoJobResponse>(`/api/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' });
  }

  public cancelJob(jobId: string): Promise<{ status: string }> {
    return this.request<{ status: string }>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
  }

  public getRecordings(page = 1, limit = 50): Promise<{ items: RecordingMetadata[]; total: number }> {
    return this.request<{ items: RecordingMetadata[]; total: number }>(
      `/api/recordings?page=${page}&limit=${limit}`,
      { method: 'GET' }
    );
  }

  public getRecording(id: string): Promise<RecordingMetadata> {
    return this.request<RecordingMetadata>(`/api/recordings/${encodeURIComponent(id)}`, { method: 'GET' });
  }

  public getRecordingMotion(id: string): Promise<{ frames: MotionFrame[]; fps: number }> {
    return this.request<{ frames: MotionFrame[]; fps: number }>(
      `/api/recordings/${encodeURIComponent(id)}/motion`,
      { method: 'GET' },
      12000
    );
  }

  public renameRecording(id: string, name: string): Promise<RecordingMetadata> {
    return this.request<RecordingMetadata>(`/api/recordings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  }

  public deleteRecording(id: string): Promise<void> {
    return this.request<void>(`/api/recordings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  public saveRevision(
    id: string,
    payload: { trim_start_ms: number; trim_end_ms: number; smoothing: number }
  ): Promise<{ revision_id: string }> {
    return this.request<{ revision_id: string }>(`/api/recordings/${encodeURIComponent(id)}/revisions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public createExport(payload: ExportRequest): Promise<ExportJobResponse> {
    return this.request<ExportJobResponse>('/api/exports', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public getExportDownloadUrl(exportId: string): string {
    return `${this.baseUrl}/api/exports/${encodeURIComponent(exportId)}/download`;
  }

  public getSystemMetrics(): Promise<SystemMetricsResponse> {
    return this.request<SystemMetricsResponse>('/api/system/metrics', { method: 'GET' });
  }

  public getBackendSettings(): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>('/api/settings', { method: 'GET' });
  }

  public patchBackendSettings(patch: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }
}

export const apiClient = new MotionForgeApiClient();
