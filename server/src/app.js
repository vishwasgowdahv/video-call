import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { config } from './config.js';
import { AppError, errorPayload } from './lib/errors.js';
import authRoutes from './routes/auth.js';
import callRoutes from './routes/calls.js';
import contactRoutes from './routes/contacts.js';
import { requireAuth } from './middleware/auth.js';
import { query } from './db.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: config.isProduction ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  if (config.allowedOrigins.length) {
    app.use(cors({ origin: config.allowedOrigins, credentials: true }));
  }

  app.use(express.json({ limit: '32kb' }));
  app.use(cookieParser());

  app.get('/api/health', async (req, res, next) => {
    try {
      await query('SELECT 1');
      res.json({ ok: true, service: 'cove', time: new Date().toISOString() });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/config', requireAuth, (req, res) => {
    res.json({
      iceServers: config.iceServers,
      callRingTimeoutSeconds: config.calls.ringTimeoutSeconds,
      disconnectGraceSeconds: config.calls.disconnectGraceSeconds,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/calls', callRoutes);
  app.use('/api/contacts', contactRoutes);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API route not found.', code: 'NOT_FOUND' });
  });

  const indexFile = path.join(config.clientDist, 'index.html');
  if (config.serveClient && fs.existsSync(indexFile)) {
    app.use(
      express.static(config.clientDist, {
        index: false,
        maxAge: config.isProduction ? '1h' : 0,
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexFile, (error) => {
        if (error) next(error);
      });
    });
  } else if (config.serveClient) {
    app.get('/', (req, res) => {
      res
        .status(503)
        .type('text/plain')
        .send('Cove API is running, but the frontend has not been built yet. Run "npm run build" in the project root.');
    });
  }

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found.', code: 'NOT_FOUND' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.', code: 'PAYLOAD_TOO_LARGE' });
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      return res.status(400).json({ error: 'Request body must be valid JSON.', code: 'INVALID_JSON' });
    }

    const { status, body } = errorPayload(error);
    if (status >= 500) console.error('[cove][http]', error);
    res.status(status).json(body);
  });

  return app;
}
