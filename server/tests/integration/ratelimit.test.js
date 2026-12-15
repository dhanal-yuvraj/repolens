'use strict';

const request = require('supertest');
const mongoose = require('mongoose');
const { connectTestDb, dropTestDb, resetDb } = require('../helpers/setup');
const { buildApp } = require('../helpers/app');
const { createRateLimiters } = require('../../src/services/rateLimiterService');
const { testConfig } = require('../helpers/setup');

beforeAll(() => connectTestDb(__filename));
afterAll(dropTestDb);
beforeEach(resetDb);

describe('rate limiting', () => {
  test('requests within the allowance succeed and expose RateLimit headers', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_GENERAL_POINTS: '3' } });
    for (let i = 0; i < 3; i += 1) {
       
      const res = await request(app).get('/api/ai/status');
      expect(res.status).toBe(200);
      expect(res.headers['ratelimit-limit']).toBe('3');
      expect(res.headers['ratelimit-remaining']).toBe(String(2 - i));
    }
  });

  test('excess requests get 429 with Retry-After and a consistent body', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_GENERAL_POINTS: '2', RATE_LIMIT_GENERAL_DURATION_SEC: '120' } });
    await request(app).get('/api/ai/status').expect(200);
    await request(app).get('/api/ai/status').expect(200);
    const res = await request(app).get('/api/ai/status');
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ success: false, code: 'RATE_LIMITED', message: expect.any(String) });
    const retry = Number(res.headers['retry-after']);
    expect(retry).toBeGreaterThan(100);
    expect(retry).toBeLessThanOrEqual(120);
    expect(res.headers['ratelimit-remaining']).toBe('0');
    expect(JSON.stringify(res.body)).not.toMatch(/consumedPoints|msBeforeNext|rl_/);
  });

  test('analysis limiter is separate from the general limiter', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_ANALYSIS_POINTS: '2' } });
    await request(app).get('/api/repos/octo/demo').expect(200);
    await request(app).get('/api/repos/octo/demo').expect(200);
    const blocked = await request(app).get('/api/repos/octo/demo');
    expect(blocked.status).toBe(429);
    expect(blocked.body.details).toEqual({ limiter: 'analysis' });
    // Other endpoints still work.
    await request(app).get('/api/ai/status').expect(200);
  });

  test('auth limiter blocks repeated login attempts', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_AUTH_POINTS: '3' } });
    for (let i = 0; i < 3; i += 1) {
       
      await request(app).post('/api/auth/login').send({ email: 'x@example.com', password: 'whatever1' }).expect(401);
    }
    const res = await request(app).post('/api/auth/login').send({ email: 'x@example.com', password: 'whatever1' });
    expect(res.status).toBe(429);
    expect(res.body.details).toEqual({ limiter: 'auth' });
  });

  test('limits are shared across two app instances via MongoDB', async () => {
    const env = { RATE_LIMIT_ANALYSIS_POINTS: '4' };
    const one = buildApp({ env, state: { shuttingDown: false } }).app;
    const two = buildApp({ env, state: { shuttingDown: false } }).app;
    await request(one).get('/api/repos/octo/demo').expect(200);
    await request(two).get('/api/repos/octo/demo').expect(200);
    await request(one).get('/api/repos/octo/demo').expect(200);
    await request(two).get('/api/repos/octo/demo').expect(200);
    expect((await request(one).get('/api/repos/octo/demo')).status).toBe(429);
    expect((await request(two).get('/api/repos/octo/demo')).status).toBe(429);
    const count = await mongoose.connection.db.collection('rate_limits').countDocuments();
    expect(count).toBeGreaterThan(0);
  });

  test('X-Forwarded-For is ignored when no proxy is trusted (no bypass)', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_GENERAL_POINTS: '2' } });
    await request(app).get('/api/ai/status').set('X-Forwarded-For', '1.1.1.1').expect(200);
    await request(app).get('/api/ai/status').set('X-Forwarded-For', '2.2.2.2').expect(200);
    const res = await request(app).get('/api/ai/status').set('X-Forwarded-For', '3.3.3.3');
    expect(res.status).toBe(429);
  });

  test('with TRUST_PROXY=1 only the proxy-appended address counts', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_GENERAL_POINTS: '2', TRUST_PROXY: '1' } });
    // A client-forged left-most value must not create a new bucket: Express takes the
    // right-most entry (the one added by the single trusted proxy).
    await request(app).get('/api/ai/status').set('X-Forwarded-For', '9.9.9.1, 10.0.0.5').expect(200);
    await request(app).get('/api/ai/status').set('X-Forwarded-For', '9.9.9.2, 10.0.0.5').expect(200);
    expect((await request(app).get('/api/ai/status').set('X-Forwarded-For', '9.9.9.3, 10.0.0.5')).status).toBe(429);
    // A genuinely different client address gets its own bucket.
    await request(app).get('/api/ai/status').set('X-Forwarded-For', '10.0.0.6').expect(200);
  });

  test('when the shared store fails, the in-memory insurance limiter still enforces limits', async () => {
    const config = testConfig({ RATE_LIMIT_AI_POINTS: '2' });
    const brokenClient = { db: () => ({ collection: () => ({ findOneAndUpdate: () => Promise.reject(new Error('mongo down')), createIndex: () => Promise.resolve() }) }) };
    const limiters = createRateLimiters({ config, mongoClient: brokenClient, dbName: 'x' });
    await expect(limiters.ai.consume('k')).resolves.toBeDefined();
    await expect(limiters.ai.consume('k')).resolves.toBeDefined();
    await expect(limiters.ai.consume('k')).rejects.toMatchObject({ remainingPoints: 0 });
  });

  test('if the limiter itself errors, the request fails closed with 503', async () => {
    const { rateLimit } = require('../../src/middleware/rateLimit');
    const failing = { points: 1, consume: () => Promise.reject(new Error('boom')) };
    const mw = rateLimit('ai', failing, { logger: { error: jest.fn() } });
    const next = jest.fn();
    await mw({ ip: '1.2.3.4' }, { set: jest.fn() }, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 503, code: 'RATE_LIMITER_UNAVAILABLE' }));
  });
});
