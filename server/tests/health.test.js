import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectTestDb, dropTestDb } from './helpers/db.js';

const app = createApp({ CLIENT_ORIGIN: 'http://localhost:5173' });

describe('app foundation', () => {
  afterAll(async () => {
    await dropTestDb();
  });

  it('reports degraded health before the database is connected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', database: 'disconnected' });
  });

  it('reports ok health once the database is connected', async () => {
    await connectTestDb('health');
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'connected' });
  });

  it('returns the JSON error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist?token=secret');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Route GET /api/does-not-exist not found' } });
  });

  it('rejects malformed JSON bodies with 400', async () => {
    const res = await request(app).post('/api/health').set('Content-Type', 'application/json').send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('applies security headers and the configured CORS origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });
});
