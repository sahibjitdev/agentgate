import { env } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function start() {
  await connectDb(env.MONGO_URI, { autoIndex: env.NODE_ENV !== 'production' });

  const app = createApp(env);
  const server = app.listen(env.PORT, () => {
    logger.info('AgentGate API listening', {
      port: env.PORT,
      env: env.NODE_ENV,
      demoMode: env.DEMO_MODE,
    });
  });

  server.on('error', async (err) => {
    logger.error('HTTP server error', { err });
    await disconnectDb().catch(() => undefined);
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutdown requested', { signal });

    const forceExit = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    server.close(async (closeErr) => {
      if (closeErr) logger.error('Error while closing HTTP server', { err: closeErr });
      try {
        await disconnectDb();
      } catch (dbErr) {
        logger.error('Error while disconnecting MongoDB', { err: dbErr });
        process.exit(1);
      }
      process.exit(closeErr ? 1 : 0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { err: reason });
  process.exit(1);
});

start().catch((err) => {
  logger.error('Failed to start AgentGate API', { err });
  process.exit(1);
});
