import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupExpiredAudio, ensureAudioWorkspace } from './server/audio/processor.ts';
import { ttsRouter } from './server/routes/ttsRoutes.ts';
import { voiceCloneRouter } from './server/routes/voiceCloneRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const startedAtMs = Date.now();

async function startServer() {
  await ensureAudioWorkspace();

  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  // Fast Cloud Run / container liveness probe
  app.get('/healthz', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      uptimeSec: Math.round((Date.now() - startedAtMs) / 1000),
    });
  });

  app.use('/api', voiceCloneRouter);
  app.use('/api', ttsRouter);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { maxAge: '1d' }));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  // Periodic background cleanup of expired temporary audio files
  const cleanupTimer = setInterval(() => {
    cleanupExpiredAudio().catch(() => undefined);
  }, 1000 * 60 * 10);
  cleanupTimer.unref();

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`HUMAN VOICE AI STUDIO listening on http://0.0.0.0:${port}`);
  });

  // Increase server request timeout for long multi-chunk audio synthesis
  server.requestTimeout = 1000 * 60 * 5;

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    clearInterval(cleanupTimer);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
