import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runMixerAiAgent } from './server/aiAgent.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/ai-agent/chat', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body.prompt !== 'string') {
        res.status(400).json({ error: 'Yêu cầu không hợp lệ: thiếu prompt.', code: 'BAD_REQUEST' });
        return;
      }

      const prompt = body.prompt.trim();
      if (!prompt || prompt.length > 4000) {
        res.status(400).json({
          error: 'Nội dung lệnh phải từ 1 đến 4000 ký tự.',
          code: 'INVALID_PROMPT_LENGTH',
        });
        return;
      }

      const rawLevel = body.thinkingLevel;
      const thinkingLevel: 'low' | 'medium' | 'high' =
        rawLevel === 'low' || rawLevel === 'medium' || rawLevel === 'high' ? rawLevel : 'medium';

      const snapshot = body.snapshot && typeof body.snapshot === 'object' ? body.snapshot : {};
      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const history = rawHistory
        .filter(
          (item): item is { role: 'user' | 'assistant'; text: string } =>
            Boolean(item) &&
            typeof item === 'object' &&
            (item.role === 'user' || item.role === 'assistant') &&
            typeof item.text === 'string',
        )
        .slice(-6)
        .map((item) => ({
          role: item.role,
          text: item.text.slice(0, 1500),
        }));

      const result = await runMixerAiAgent({
        prompt,
        thinkingLevel,
        snapshot,
        history,
      });

      res.json(result);
    } catch (err: unknown) {
      const errorObj = err as { status?: number; statusCode?: number; code?: string; message?: string };
      const status =
        typeof errorObj.status === 'number'
          ? errorObj.status
          : typeof errorObj.statusCode === 'number'
            ? errorObj.statusCode
            : 500;
      const message = errorObj.message || 'Lỗi kết nối máy chủ AI Agent.';

      if (status === 403 || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
        res.status(403).json({
          error: 'Khóa Gemini API chưa hợp lệ hoặc thiếu quyền. Hãy kiểm tra trong Settings > Secrets.',
          code: 'API_KEY_INVALID',
        });
        return;
      }
      if (status === 429 || message.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'Đã chạm giới hạn lượt gọi Gemini API (429). Vui lòng thử lại sau hoặc nâng cấp gói API.',
          code: 'RESOURCE_EXHAUSTED',
        });
        return;
      }

      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: message,
        code: errorObj.code || 'AGENT_ERROR',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[HTNproX X32 Server] Listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

void startServer();
