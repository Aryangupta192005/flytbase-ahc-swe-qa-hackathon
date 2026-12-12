
import { io, type Socket } from 'socket.io-client';
import { CLIENT_EVENTS } from '@cockpit/protocol';

export type SocketStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

type Handler = (payload: unknown) => void;

const SERVER_KICK_RETRY_MS = 1000;
const REJECTED_RETRY_MS = 2000;

export class SocketClient {
  status: SocketStatus = 'disconnected';

  private socket: Socket | null = null;
  private handlers = new Map<string, Set<Handler>>();
  private telemetryTopics = new Set<string>();
  private statusListeners = new Set<(s: SocketStatus) => void>();

  connect(url: string, orgId: string): void {
    if (this.socket) this.disconnect();

    this.setStatus('connecting');

    const socket = io(url, {
      auth: { 'org-id': orgId },
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    this.socket = socket;

    socket.on('connect', () => {
      this.setStatus('connected');

      for (const topic of this.telemetryTopics) {
        socket.emit(CLIENT_EVENTS.SUBSCRIBE, { topic });
      }
    });

    socket.on('connect_error', () => {
      this.setStatus('reconnecting');

      if (!socket.active) {
        setTimeout(() => {
          if (this.socket === socket && !socket.connected) {
            socket.connect();
          }
        }, REJECTED_RETRY_MS);
      }
    });

    socket.on('disconnect', (reason: string) => {
      if (reason === 'io client disconnect') {
        this.setStatus('disconnected');
        return;
      }

      this.setStatus('reconnecting');

      if (reason === 'io server disconnect') {
        setTimeout(() => {
          if (this.socket === socket) socket.connect();
        }, SERVER_KICK_RETRY_MS);
      }
    });

    socket.io.on('reconnect_failed', () => {
      this.setStatus('disconnected');
    });

    socket.onAny((event: string, payload: unknown) => {
      const set = this.handlers.get(event);
      if (!set) return;

      for (const handler of set) {
        handler(payload);
      }
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }

    this.setStatus('disconnected');
  }

  onStatus(cb: (s: SocketStatus) => void): () => void {
    this.statusListeners.add(cb);

    return () => {
      this.statusListeners.delete(cb);
    };
  }

  /** Listen for a custom Socket.IO event without subscribing to a telemetry topic. */
  on<T = unknown>(
    event: string,
    handler: (payload: T) => void,
  ): () => void {
    const wrapped: Handler = (payload) => handler(payload as T);

    let set = this.handlers.get(event);

    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }

    set.add(wrapped);

    return () => {
      const current = this.handlers.get(event);
      if (!current) return;

      current.delete(wrapped);

      if (current.size === 0) {
        this.handlers.delete(event);
      }
    };
  }

  /** Send a custom Socket.IO event to the backend. */
  emit(event: string, payload: unknown): void {
    if (this.socket?.connected) {
      this.socket.emit(event, payload);
    }
  }

  /** Ref-counted subscription for telemetry topics. */
  subscribe(topic: string, handler: Handler): () => void {
    let set = this.handlers.get(topic);

    if (!set) {
      set = new Set();
      this.handlers.set(topic, set);
      this.telemetryTopics.add(topic);

      if (this.socket?.connected) {
        this.socket.emit(CLIENT_EVENTS.SUBSCRIBE, { topic });
      }
    }

    set.add(handler);

    return () => {
      const current = this.handlers.get(topic);
      if (!current) return;

      current.delete(handler);

      if (current.size === 0) {
        this.handlers.delete(topic);
        this.telemetryTopics.delete(topic);

        if (this.socket?.connected) {
          this.socket.emit(CLIENT_EVENTS.UNSUBSCRIBE, { topic });
        }
      }
    };
  }

  private setStatus(s: SocketStatus): void {
    if (this.status === s) return;

    this.status = s;

    for (const listener of this.statusListeners) {
      listener(s);
    }
  }
}

export const socketClient = new SocketClient();
