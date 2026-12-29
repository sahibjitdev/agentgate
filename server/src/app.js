import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env as defaultEnv } from './config/env.js';
import { isDbConnected } from './config/db.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const JSON_BODY_LIMIT = '256kb';

/**
 * Builds the Express application without binding a port so Supertest can import it.
 * @param {{ CLIENT_ORIGIN: string }} [config]
 */
export function createApp(config = defaultEnv) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.CLIENT_ORIGIN,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'x-agent-key', 'x-admin-key'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT, strict: true }));

  app.get('/api/health', (req, res) => {
    const connected = isDbConnected();
    res.status(connected ? 200 : 503).json({
      status: connected ? 'ok' : 'degraded',
      database: connected ? 'connected' : 'disconnected',
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
