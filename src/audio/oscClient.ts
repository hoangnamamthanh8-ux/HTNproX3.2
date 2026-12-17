import { OscLinkStatus } from '../types/mixer';
import { decodeOscMessage, encodeOscMessage } from '../utils/dspMath';

export interface OscClientCallbacks {
  onStatusChange: (status: OscLinkStatus, latencyMs: number | null, error?: string | null) => void;
  onOscMessage: (decoded: { address: string; typeTag: string; args: (number | string)[] }) => void;
  onLog?: (dir: 'TX' | 'RX', transport: string, msg: string) => void;
}

class WifiOscClient {
  private ws: WebSocket | null = null;
  private url = '';
  private autoReconnect = true;
  private manualClose = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  private pingSentAt = 0;
  private lastLatencyMs: number | null = null;
  private callbacks: OscClientCallbacks | null = null;

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(url: string, autoReconnect: boolean, callbacks: OscClientCallbacks) {
    this.disconnect(true);
    const trimmed = String(url || '').trim();
    if (!/^wss?:\/\/.+/i.test(trimmed)) {
      callbacks.onStatusChange(
        'error',
        null,
        'URL WebSocket không hợp lệ (cần bắt đầu bằng ws:// hoặc wss://)',
      );
      return;
    }

    this.url = trimmed;
    this.autoReconnect = autoReconnect;
    this.manualClose = false;
    this.callbacks = callbacks;
    this.openSocket();
  }

  private openSocket() {
    if (!this.url || !this.callbacks) return;
    this.callbacks.onStatusChange('connecting', this.lastLatencyMs, null);

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể mở WebSocket OSC';
      this.callbacks.onStatusChange('error', null, msg);
      this.scheduleReconnect();
      return;
    }

    socket.binaryType = 'arraybuffer';
    this.ws = socket;

    const connectTimeout = setTimeout(() => {
      if (socket.readyState === WebSocket.CONNECTING) {
        try {
          socket.close();
        } catch {
          // ignore
        }
        this.callbacks?.onStatusChange(
          'error',
          null,
          `Hết thời gian kết nối tới ${this.url}`,
        );
      }
    }, 3500);

    socket.onopen = () => {
      clearTimeout(connectTimeout);
      this.reconnectAttempt = 0;
      this.callbacks?.onStatusChange('connected', this.lastLatencyMs, null);
      this.callbacks?.onLog?.('TX', 'WIFI-OSC', `WS Connected -> ${this.url}`);
      this.sendOsc('/xinfo');
      this.sendOsc('/xremote');
      this.pingSentAt = performance.now();

      if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.pingSentAt = performance.now();
          this.sendOsc('/xremote');
        }
      }, 6500);
    };

    socket.onmessage = async (ev) => {
      if (this.pingSentAt > 0) {
        const rtt = Math.max(1, Math.round(performance.now() - this.pingSentAt));
        this.lastLatencyMs = rtt;
        this.pingSentAt = 0;
        this.callbacks?.onStatusChange('connected', rtt, null);
      }

      try {
        if (typeof ev.data === 'string') {
          const parsed = JSON.parse(ev.data) as {
            address?: string;
            args?: (number | string)[];
            pong?: boolean;
          };
          if (parsed && typeof parsed.address === 'string') {
            this.callbacks?.onOscMessage({
              address: parsed.address,
              typeTag: ',f',
              args: Array.isArray(parsed.args) ? parsed.args : [],
            });
          }
          return;
        }

        const buf =
          ev.data instanceof ArrayBuffer
            ? new Uint8Array(ev.data)
            : ev.data instanceof Blob
              ? new Uint8Array(await ev.data.arrayBuffer())
              : null;
        if (!buf) return;
        const decoded = decodeOscMessage(buf);
        if (decoded) {
          this.callbacks?.onOscMessage(decoded);
        }
      } catch {
        // Ignore malformed incoming packet
      }
    };

    socket.onerror = () => {
      clearTimeout(connectTimeout);
      if (!this.manualClose) {
        this.callbacks?.onStatusChange(
          'error',
          null,
          `Không thể kết nối WS Bridge (${this.url}). Hãy chạy node osc_bridge.js trên máy kết nối mixer.`,
        );
      }
    };

    socket.onclose = () => {
      clearTimeout(connectTimeout);
      if (this.keepAliveTimer) {
        clearInterval(this.keepAliveTimer);
        this.keepAliveTimer = null;
      }
      if (this.manualClose) {
        this.callbacks?.onStatusChange('disconnected', null, null);
        return;
      }
      if (this.autoReconnect) {
        this.callbacks?.onStatusChange('connecting', null, 'Đang tự động kết nối lại Wi-Fi OSC...');
        this.scheduleReconnect();
      } else {
        this.callbacks?.onStatusChange('disconnected', null, 'Kết nối Wi-Fi OSC đã đóng');
      }
    };
  }

  private scheduleReconnect() {
    if (this.manualClose || !this.autoReconnect) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delayMs = Math.min(12000, 1500 * Math.pow(2, this.reconnectAttempt));
    this.reconnectAttempt = Math.min(4, this.reconnectAttempt + 1);
    this.reconnectTimer = setTimeout(() => {
      if (!this.manualClose) this.openSocket();
    }, delayMs);
  }

  sendOsc(address: string, floatArg?: number): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      const pkt = encodeOscMessage(address, floatArg);
      this.ws.send(pkt);
      return true;
    } catch {
      return false;
    }
  }

  ping() {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.pingSentAt = performance.now();
      this.sendOsc('/xinfo');
    }
  }

  disconnect(silent = false) {
    this.manualClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.lastLatencyMs = null;
    this.pingSentAt = 0;
    if (!silent) {
      this.callbacks?.onStatusChange('disconnected', null, null);
    }
  }
}

export const wifiOscClient = new WifiOscClient();
