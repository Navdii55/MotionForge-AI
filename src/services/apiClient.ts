import type {
  ApiError,
  CalibrationResponse,
  CaptureDevice,
  CaptureStartRequest,
  CaptureStartResponse,
  CaptureStatusResponse,
  ExportJobResponse,
  ExportRequest,
  HealthResponse,
  RecordStartResponse,
  RecordingMetadata,
  SystemMetricsResponse,
  VideoJobResponse,
} from '@/src/types/api';
import type { MotionFrame } from '@/src/types/motion';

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
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  return (envUrl && envUrl.trim()) || 'http://127.0.0.1:8000';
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

  private async request<T>(path: string, init?: RequestInit, timeoutMs = 4500): Promise<T> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers = new Headers(init?.headers);
      if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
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
          parsed?.code ?? `HTTP_${response.status}`,
          parsed?.message ?? `Backend request failed (${response.status})`,
          parsed?.details
        );
      }

      if (response.status === 204) {
        return undefined as T;
      }

      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof BackendApiError) {
        throw err;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new BackendApiError(504, 'TIMEOUT', 'Backend request timed out');
      }
      throw new BackendApiError(
        0,
        'BACKEND_UNREACHABLE',
        err instanceof Error ? err.message : 'Unable to reach Python backend'
      );
    } finally {
      window.clearTimeout(timer);
    }
  }

  public getHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/api/health', { method: 'GET' }, 2500);
  }

  public getDevices(): Promise<CaptureDevice[]> {
    return this.request<CaptureDevice[]>('/api/devices', { method: 'GET' });
  }

  public startCapture(payload: CaptureStartRequest): Promise<CaptureStartResponse> {
    return this.request<CaptureStartResponse>('/api/capture/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public stopCapture(sessionId: string): Promise<{ status: string }> {
    return this.request<{ status: string }>('/api/capture/stop', {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionId }),
    });
  }

  public getCaptureStatus(): Promise<CaptureStatusResponse> {
    return this.request<CaptureStatusResponse>('/api/capture/status', { method: 'GET' });
  }

  public getCapturePreviewUrl(sessionId: string): string {
    return `${this.baseUrl}/api/capture/${encodeURIComponent(sessionId)}/preview`;
  }

  public calibrateCapture(sessionId: string): Promise<CalibrationResponse> {
    return this.request<CalibrationResponse>(`/api/capture/${encodeURIComponent(sessionId)}/calibrate`, {
      method: 'POST',
    });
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
