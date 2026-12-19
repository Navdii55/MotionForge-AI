import type { WsPoseMessage } from '@/src/types/api';
import { validateWsServerMessage } from '@/src/services/wsValidation';

export interface PoseSocketHandlers {
  onPose: (pose: WsPoseMessage) => void;
  onStatus: (state: string, message?: string) => void;
  onError: (code: string, message: string) => void;
  onClose: (reason: string) => void;
}

export class PoseWebSocketService {
  private socket: WebSocket | null = null;
  private lastSeq = -1;
  private lastTimestampMs = -1;
  private staleTimer: number | null = null;
  private activeSessionId: string | null = null;

  public connect(baseHttpUrl: string, sessionId: string, handlers: PoseSocketHandlers): void {
    this.disconnect();

    this.activeSessionId = sessionId;
    this.lastSeq = -1;
    this.lastTimestampMs = -1;

    const wsBase = baseHttpUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:').replace(/\/+$/, '');
    const url = `${wsBase}/ws/pose?session_id=${encodeURIComponent(sessionId)}`;

    try {
      this.socket = new WebSocket(url);
    } catch (err) {
      handlers.onError('WS_INIT_FAILED', err instanceof Error ? err.message : 'Failed to open WebSocket');
      return;
    }

    const resetStaleWatchdog = () => {
      if (this.staleTimer !== null) {
        window.clearTimeout(this.staleTimer);
      }
      this.staleTimer = window.setTimeout(() => {
        handlers.onStatus('stale', 'No pose packets received within 1500ms');
      }, 1500);
    };

    this.socket.onopen = () => {
      handlers.onStatus('starting', 'WebSocket stream connected');
      resetStaleWatchdog();
    };

    this.socket.onmessage = (event) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(event.data));
      } catch {
        handlers.onError('WS_INVALID_JSON', 'Malformed JSON packet received from /ws/pose');
        return;
      }

      const validation = validateWsServerMessage(parsed);
      if (!validation.ok) {
        handlers.onError(validation.code, validation.reason);
        return;
      }

      const msg = validation.message;
      if (msg.type === 'pose') {
        if (msg.session_id !== this.activeSessionId) return;
        // Discard stale or out-of-order packets per BACKEND_SCHEMA.md
        if (msg.seq <= this.lastSeq || msg.t_ms < this.lastTimestampMs) {
          return;
        }
        resetStaleWatchdog();
        this.lastSeq = msg.seq;
        this.lastTimestampMs = msg.t_ms;
        handlers.onPose(msg);
      } else if (msg.type === 'status') {
        if (msg.session_id !== this.activeSessionId) return;
        if (msg.state === 'tracked' || msg.state === 'starting' || msg.state === 'low_confidence') {
          resetStaleWatchdog();
        }
        handlers.onStatus(msg.state, msg.message);
      } else if (msg.type === 'error') {
        if (msg.session_id && msg.session_id !== this.activeSessionId) return;
        handlers.onError(msg.code, msg.message);
      }
    };

    this.socket.onerror = () => {
      handlers.onError('WS_TRANSPORT_ERROR', 'WebSocket connection error');
    };

    this.socket.onclose = (event) => {
      if (this.staleTimer !== null) {
        window.clearTimeout(this.staleTimer);
        this.staleTimer = null;
      }
      this.activeSessionId = null;
      handlers.onClose(event.reason || `Closed (${event.code})`);
    };
  }

  public disconnect(): void {
    if (this.staleTimer !== null) {
      window.clearTimeout(this.staleTimer);
      this.staleTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.onopen = null;
        this.socket.onmessage = null;
        this.socket.onerror = null;
        this.socket.onclose = null;
        if (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING) {
          this.socket.close(1000, 'Client disconnected');
        }
      } catch {
        // Ignore cleanup errors
      }
      this.socket = null;
    }
    this.activeSessionId = null;
    this.lastSeq = -1;
    this.lastTimestampMs = -1;
  }
}

export const poseSocket = new PoseWebSocketService();
