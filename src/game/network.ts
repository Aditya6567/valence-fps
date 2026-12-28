import type { C2SMessage, S2CMessage } from '../../shared/protocol.js';

export type ServerMessageHandler = (msg: S2CMessage) => void;

export class GameNetwork {
  private ws: WebSocket | null = null;
  private handlers = new Set<ServerMessageHandler>();
  private openPromise: Promise<void> | null = null;
  onDisconnect: (() => void) | null = null;

  subscribe(fn: ServerMessageHandler): () => void {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.openPromise) return this.openPromise;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    this.openPromise = new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.openPromise = null;
        resolve();
      };
      ws.onerror = () => {
        this.openPromise = null;
        reject(new Error('Could not connect to game server.'));
      };
      ws.onclose = () => {
        this.ws = null;
        this.openPromise = null;
        if (this.onDisconnect) this.onDisconnect();
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data as string) as S2CMessage;
          for (const h of this.handlers) h(msg);
        } catch {
          // ignore malformed packet
        }
      };
    });

    return this.openPromise;
  }

  send(msg: C2SMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
