import dgram from 'dgram';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function isValidOscHost(host: string): boolean {
  const trimmed = String(host || '').trim();
  if (!trimmed || trimmed.length > 253) return false;
  if (/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(trimmed)) {
    return true;
  }
  return /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(
    trimmed,
  );
}

function buildOscXinfoPacket(): Buffer {
  // "/xinfo\0\0,\0\0\0"
  return Buffer.from([0x2f, 0x78, 0x69, 0x6e, 0x66, 0x6f, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00]);
}

function getLocalIpv4Interfaces(): { name: string; address: string; subnetPrefix: string }[] {
  const result: { name: string; address: string; subnetPrefix: string }[] = [];
  const ifaces = os.networkInterfaces();
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address) {
        const parts = entry.address.split('.');
        result.push({
          name,
          address: entry.address,
          subnetPrefix: parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}` : entry.address,
        });
      }
    }
  }
  return result.slice(0, 8);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    const localInterfaces = getLocalIpv4Interfaces();
    res.json({
      ok: true,
      oscUdpReady: true,
      remoteSyncReady: true,
      localInterfaces,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/app/version', (_req, res) => {
    res.json({
      ok: true,
      version: '2.1.0',
      label: 'v2.1 Pro DSP',
      channel: 'stable',
      buildDate: new Date().toISOString().slice(0, 10),
      offlineZipUrl: '/downloads/HTNproX-X32-Offline.zip',
      notes: [
        'Khắc phục trễ tiếng, rè nghẹt & fallback kết nối cho Roland/Edirol UA-25EX (USB 1.1)',
        'Hỗ trợ OSC & hồ sơ tự động cho X32 / M32 / XR12 / MR12 / XR18 / MR18',
        'Nâng cấp màn hình EQ với sóng RTA xanh dương & đỉnh giữ Peak-Hold',
        'Thêm chức năng kiểm tra & tải bản cập nhật Offline trong hộp thoại Giới thiệu',
      ],
    });
  });

  // Live LAN / Wi-Fi Remote Control Sync (iPad / Phone companion)
  type RemoteClient = { id: number; res: express.Response };
  let remoteClients: RemoteClient[] = [];
  let remoteClientSeq = 1;
  let lastRemoteState: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
    channels: [],
    masterFader: 75,
    masterMute: false,
    sceneSlot: 1,
    appTheme: 'obsidian',
  };

  app.get('/api/remote/state', (_req, res) => {
    res.json({
      ok: true,
      clients: remoteClients.length,
      localInterfaces: getLocalIpv4Interfaces(),
      state: lastRemoteState,
    });
  });

  app.get('/api/remote/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    const id = remoteClientSeq++;
    remoteClients.push({ id, res });
    res.write(`data: ${JSON.stringify({ type: 'snapshot', state: lastRemoteState, clients: remoteClients.length })}\n\n`);
    req.on('close', () => {
      remoteClients = remoteClients.filter((c) => c.id !== id);
    });
  });

  app.post('/api/remote/update', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ ok: false, error: 'Payload điều khiển không hợp lệ.' });
      return;
    }
    const patch = (body.state && typeof body.state === 'object' ? body.state : body) as Record<string, unknown>;
    lastRemoteState = {
      ...lastRemoteState,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    const msg = `data: ${JSON.stringify({ type: 'patch', patch, clients: remoteClients.length, updatedAt: lastRemoteState.updatedAt })}\n\n`;
    for (const client of remoteClients) {
      try {
        client.res.write(msg);
      } catch {
        // drop dead client on close
      }
    }
    res.json({ ok: true, clients: remoteClients.length, updatedAt: lastRemoteState.updatedAt });
  });

  app.post('/api/osc/probe', async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const ip = typeof body?.ip === 'string' ? body.ip.trim() : '';
    const port = Number(body?.port ?? 10023);
    const timeoutMs = Math.max(300, Math.min(2500, Number(body?.timeoutMs ?? 1100) || 1100));

    if (!isValidOscHost(ip) || !Number.isInteger(port) || port < 1 || port > 65535) {
      res.status(400).json({ ok: false, reachable: false, error: 'Địa chỉ IP hoặc cổng OSC không hợp lệ.' });
      return;
    }

    const sock = dgram.createSocket('udp4');
    const startedAt = Date.now();
    let settled = false;

    const finish = (payload: {
      ok: boolean;
      reachable: boolean;
      latencyMs: number | null;
      xinfo?: string;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      try {
        sock.close();
      } catch {
        // ignore close error
      }
      res.json(payload);
    };

    const timer = setTimeout(() => {
      finish({
        ok: true,
        reachable: false,
        latencyMs: null,
        error: `Không có phản hồi OSC từ ${ip}:${port} sau ${timeoutMs}ms (nếu đang chạy trên Cloud, hãy dùng Desktop App hoặc Bridge local).`,
      });
    }, timeoutMs);

    sock.on('message', (msg) => {
      clearTimeout(timer);
      const latencyMs = Math.max(1, Date.now() - startedAt);
      const printable = msg.toString('utf8').replace(/[^\x20-\x7e]+/g, ' ').trim();
      finish({
        ok: true,
        reachable: true,
        latencyMs,
        xinfo: printable || `${msg.length} bytes`,
      });
    });

    sock.on('error', (err) => {
      clearTimeout(timer);
      finish({
        ok: false,
        reachable: false,
        latencyMs: null,
        error: err.message || 'Lỗi socket UDP OSC.',
      });
    });

    const packet = buildOscXinfoPacket();
    sock.send(packet, port, ip, (err) => {
      if (err) {
        clearTimeout(timer);
        finish({
          ok: false,
          reachable: false,
          latencyMs: null,
          error: err.message || 'Không thể gửi gói UDP /xinfo.',
        });
      }
    });
  });

  app.post('/api/osc/send', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const ip = typeof body?.ip === 'string' ? body.ip.trim() : '';
    const port = Number(body?.port ?? 10023);
    const rawBytes = Array.isArray(body?.bytes) ? body.bytes : [];

    if (!isValidOscHost(ip) || !Number.isInteger(port) || port < 1 || port > 65535) {
      res.status(400).json({ ok: false, error: 'Địa chỉ IP hoặc cổng OSC không hợp lệ.' });
      return;
    }
    if (rawBytes.length === 0 || rawBytes.length > 2048) {
      res.status(400).json({ ok: false, error: 'Gói dữ liệu OSC không hợp lệ.' });
      return;
    }
    const cleanBytes = Buffer.from(
      rawBytes.map((n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0)))),
    );
    const sock = dgram.createSocket('udp4');
    sock.send(cleanBytes, port, ip, (err) => {
      try {
        sock.close();
      } catch {
        // ignore
      }
      if (err) {
        res.status(502).json({ ok: false, error: err.message });
        return;
      }
      res.json({ ok: true, bytesSent: cleanBytes.length });
    });
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false } : { hmr: { server: httpServer } }),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[HTNproX X32 Server] Listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

void startServer();
