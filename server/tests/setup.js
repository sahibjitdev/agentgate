import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

process.env.NODE_ENV = 'test';
process.env.MONGO_URI_TEST ??= 'mongodb://127.0.0.1:27017/agentgate_test';
process.env.MONGO_URI ??= process.env.MONGO_URI_TEST;
process.env.CLIENT_ORIGIN ??= 'http://localhost:5173';
process.env.ADMIN_API_KEY ??= 'test-admin-key-0123456789';
