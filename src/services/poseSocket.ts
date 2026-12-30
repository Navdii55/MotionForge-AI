import { backendEndpoint } from './apiClient.ts';
import { parseTrackingMessage } from './trackingValidation.ts';
import type { StreamMessage } from './trackingValidation';
import type { Connection } from '../types/tracking';

interface PoseSocketHandlers {
  onMessage: (message: StreamMessage) => void;
  onState: (state: Connection) => void;
  onStale: () => void;
}

export class PoseWebSocketService {
  private cancel?: () => void;

  connect(base: string, sessionId: string, handlers: PoseSocketHandlers, raw = false, compact = false): void {
    this.disconnect();
    const url = backendEndpoint(base, '/ws/pose');
    url.protocol = 'ws:';
    url.searchParams.set('session_id', sessionId);
    url.searchParams.set('version', '2');
    if (raw) url.searchParams.set('raw', 'true');
    else if (compact) url.searchParams.set('compact', 'true');
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let watchdog: ReturnType<typeof setTimeout>;
    let heartbeat: ReturnType<typeof setTimeout>;
    let attempt = 0;
    let stopped = false;
    let lastSeq = -1;
    let lastTime = -1;
    const open = () => {
      handlers.onState(attempt ? 'reconnecting' : 'connecting');
      let connection: WebSocket;
      try {
        connection = socket = new WebSocket(url);
      } catch {
        handlers.onState('failed');
        return;
      }
      const current = () => !stopped && socket === connection;
      const watchConnection = () => {
        clearTimeout(heartbeat);
        heartbeat = setTimeout(() => { if (current()) connection.close(); }, 5000);
      };
      watchConnection();
      connection.onopen = () => {
        if (current()) handlers.onState('connected');
      };
      connection.onmessage = ({ data }) => {
        if (!current()) return;
        const msg = parseTrackingMessage(data);
        if (!msg || (msg.session_id && msg.session_id !== sessionId)) return;
        watchConnection();
        if (msg.type === 'pose') {
          if (msg.seq <= lastSeq || msg.t_ms <= lastTime) return;
          lastSeq = msg.seq;
          lastTime = msg.t_ms;
          clearTimeout(watchdog);
          watchdog = setTimeout(handlers.onStale, 1500);
          attempt = 0;
        } else if (msg.type === 'error' && msg.code !== 'CLIENT_LIMIT') {
          this.disconnect();
          handlers.onState(['SESSION_NOT_FOUND', 'NO_ACTIVE_SESSION'].includes(msg.code) ? 'expired' : 'failed');
        } else if (msg.type === 'status' && msg.state === 'stopped') {
          this.disconnect();
          handlers.onState('expired');
        }
        handlers.onMessage(msg);
      };
      connection.onclose = ({ code }) => {
        if (!current()) return;
        clearTimeout(watchdog);
        clearTimeout(heartbeat);
        handlers.onStale();
        if (code === 1008 || attempt >= 5) {
          handlers.onState('failed');
          return;
        }
        handlers.onState('reconnecting');
        retry = setTimeout(open, Math.min(400 * 2 ** attempt++, 5000));
      };
    };
    this.cancel = () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(watchdog);
      clearTimeout(heartbeat);
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    };
    open();
  }

  disconnect(): void {
    this.cancel?.();
    this.cancel = undefined;
  }
}

export const poseSocket = new PoseWebSocketService();
