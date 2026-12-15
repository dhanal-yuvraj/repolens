'use strict';

const request = require('supertest');
const { connectTestDb, dropTestDb } = require('../helpers/setup');
const { buildApp } = require('../helpers/app');

beforeAll(() => connectTestDb(__filename));
afterAll(dropTestDb);

describe('health & readiness', () => {
  test('GET /api/health is ok and hides instance id by default', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { status: 'ok' } });
    expect(res.body.data.instance).toBeUndefined();
    expect(res.headers['x-instance-id']).toBeUndefined();
    expect(res.headers['x-request-id']).toBeDefined();
  });

  test('instance id is exposed only when EXPOSE_INSTANCE_ID=true', async () => {
    const { app } = buildApp({ env: { EXPOSE_INSTANCE_ID: 'true', INSTANCE_ID: 'api-test-1' } });
    const res = await request(app).get('/api/health');
    expect(res.body.data.instance).toBe('api-test-1');
    expect(res.headers['x-instance-id']).toBe('api-test-1');
  });

  test('GET /api/ready checks the database', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/ready');
    expect(res.status).toBe(200);
    expect(res.body.data.checks.database).toBe('up');
  });

  test('ready returns 503 while shutting down', async () => {
    const { app } = buildApp({ state: { shuttingDown: true } });
    const res = await request(app).get('/api/ready');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_READY' });
  });

  test('health endpoints are not rate limited', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_GENERAL_POINTS: '2' } });
    for (let i = 0; i < 6; i += 1) {
       
      expect((await request(app).get('/api/health')).status).toBe(200);
    }
  });

  test('unknown endpoints return consistent 404 JSON', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND' });
  });
});
