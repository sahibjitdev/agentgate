import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

mongoose.set('strictQuery', true);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Connects the shared Mongoose connection with linear backoff retries.
 * The URI is never logged because it may contain credentials.
 * @param {string} uri
 * @param {{ dbName?: string, retries?: number, retryDelayMs?: number, serverSelectionTimeoutMs?: number, autoIndex?: boolean }} [options]
 */
export async function connectDb(uri, options = {}) {
  const {
    dbName,
    retries = 5,
    retryDelayMs = 2000,
    serverSelectionTimeoutMs = 5000,
    autoIndex = true,
  } = options;

  if (typeof uri !== 'string' || uri.trim() === '') {
    throw new TypeError('connectDb requires a non-empty MongoDB URI');
  }

  for (let attempt = 1; ; attempt += 1) {
    try {
      await mongoose.connect(uri, {
        dbName,
        autoIndex,
        serverSelectionTimeoutMS: serverSelectionTimeoutMs,
      });
      logger.info('MongoDB connected', {
        host: mongoose.connection.host,
        db: mongoose.connection.name,
      });
      return mongoose.connection;
    } catch (err) {
      if (attempt > retries) {
        logger.error('MongoDB connection failed', { attempt, err });
        throw err;
      }
      const retryInMs = retryDelayMs * attempt;
      logger.warn('MongoDB connection attempt failed; retrying', {
        attempt,
        retryInMs,
        error: err.message,
      });
      await sleep(retryInMs);
    }
  }
}

export async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('MongoDB disconnected');
  }
}

export function isDbConnected() {
  return mongoose.connection.readyState === 1;
}
