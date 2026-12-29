import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../../src/config/db.js';

/**
 * Connects to an isolated, per-file test database on MONGO_URI_TEST.
 * @param {string} suiteName
 */
export async function connectTestDb(suiteName) {
  const dbName = `agentgate_test_${suiteName}_${process.pid}`;
  await connectDb(process.env.MONGO_URI_TEST, { dbName, retries: 0, serverSelectionTimeoutMs: 3000 });
  return dbName;
}

export async function dropTestDb() {
  const { name } = mongoose.connection;
  if (!name || !name.startsWith('agentgate_test_')) {
    throw new Error(`Refusing to drop non-test database "${name}"`);
  }
  await mongoose.connection.dropDatabase();
  await disconnectDb();
}
