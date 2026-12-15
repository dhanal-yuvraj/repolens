'use strict';

/**
 * Regression tests for the fixes made after the independent security / QA review
 * (see docs/SECURITY_REVIEW.md).
 */
const request = require('supertest');
const User = require('../../src/models/User');
const { connectTestDb, dropTestDb, resetDb, testConfig } = require('../helpers/setup');
const { buildApp, registerAgent } = require('../helpers/app');
const { json } = require('../helpers/mockGithub');
const { createGithubClient } = require('../../src/services/githubClient');
const { mergeWithPrevious } = require('../../src/services/analysisService');

beforeAll(() => connectTestDb(__filename));
afterAll(dropTestDb);
beforeEach(resetDb);

const logger = { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() };
const ghClient = (fetchImpl) => createGithubClient({ config: testConfig(), logger, fetchImpl });

describe('GitHub client hardening', () => {
  test('follows a same-origin redirect (renamed repository)', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: 'https://api.github.com/repositories/42' } }))
      .mockResolvedValueOnce(json({ full_name: 'new/name' }));
    const res = await ghClient(fetchImpl).get('/repos/old/name');
    expect(res.data.full_name).toBe('new/name');
    expect(String(fetchImpl.mock.calls[1][0])).toBe('https://api.github.com/repositories/42');
  });

  test('refuses a redirect to another origin (SSRF)', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }));
    await expect(ghClient(fetchImpl).get('/repos/a/b')).rejects.toMatchObject({ code: 'GITHUB_BAD_RESPONSE' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('a rate-limited 403 is an error even when 403 is an allowed status', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(json({ message: 'API rate limit exceeded' }, 403, { 'x-ratelimit-remaining': '0' }));
    await expect(ghClient(fetchImpl).get('/repos/a/b/contributors', { allowStatuses: [403] })).rejects.toMatchObject({
      code: 'GITHUB_RATE_LIMITED',
    });
  });

  test('a non-rate-limit 403 is still returned to the caller when allowed', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(json({ message: 'too large to list' }, 403));
    const res = await ghClient(fetchImpl).get('/repos/a/b/contributors', { allowStatuses: [403] });
    expect(res.status).toBe(403);
  });
});

describe('partial refresh merge', () => {
  test('failed sections keep the previous data and are marked servedFromCache', () => {
    const previous = { tree: { entries: [1] }, languages: { JS: 1 }, warnings: [] };
    const fresh = { tree: null, languages: { JS: 2 }, warnings: [{ section: 'tree', code: 'GITHUB_UNAVAILABLE' }] };
    const merged = mergeWithPrevious(fresh, previous);
    expect(merged.tree).toEqual({ entries: [1] });
    expect(merged.languages).toEqual({ JS: 2 });
    expect(merged.warnings).toEqual([{ section: 'tree', code: 'GITHUB_UNAVAILABLE', servedFromCache: true }]);
  });

  test('without previous data the warning is kept as-is', () => {
    const fresh = { tree: null, warnings: [{ section: 'tree', code: 'X' }] };
    expect(mergeWithPrevious(fresh, null)).toBe(fresh);
  });
});

describe('forced refresh', () => {
  test('anonymous ?refresh=true is ignored and served from cache', async () => {
    const { app, github } = buildApp();
    await request(app).get('/api/repos/octo/demo').expect(200);
    const before = github.calls.length;
    const res = await request(app).get('/api/repos/octo/demo?refresh=true').expect(200);
    expect(res.body.data.meta.cached).toBe(true);
    expect(github.calls.length).toBe(before);
  });

  test('signed-in refresh right after a fetch is throttled to the cached copy', async () => {
    const { app, github } = buildApp();
    const { agent } = await registerAgent(app);
    await agent.get('/api/repos/octo/demo').expect(200);
    const before = github.calls.length;
    const res = await agent.get('/api/repos/octo/demo?refresh=true').expect(200);
    expect(res.body.data.meta.cached).toBe(true);
    expect(github.calls.length).toBe(before);
  });
});

describe('per-account login limiter', () => {
  const env = { RATE_LIMIT_AUTH_POINTS: '100', RATE_LIMIT_LOGIN_ACCOUNT_POINTS: '2' };

  test('locks an account after repeated failures, even for the right password; other accounts unaffected', async () => {
    const { app } = buildApp({ env });
    await registerAgent(app, { email: 'victim@example.com', username: 'victim' });
    await registerAgent(app, { email: 'other@example.com', username: 'other' });
    const bad = { email: 'victim@example.com', password: 'wrong-password' };
    await request(app).post('/api/auth/login').send(bad).expect(401);
    await request(app).post('/api/auth/login').send(bad).expect(401);
    const locked = await request(app).post('/api/auth/login').send({ email: 'victim@example.com', password: 'password123' });
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe('RATE_LIMITED');
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    await request(app).post('/api/auth/login').send({ email: 'other@example.com', password: 'password123' }).expect(200);
  });

  test('a successful login resets the failure counter', async () => {
    const { app } = buildApp({ env });
    await registerAgent(app, { email: 'a@example.com', username: 'aaaa' });
    await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'nope-nope' }).expect(401);
    await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'password123' }).expect(200);
    await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'nope-nope' }).expect(401);
    await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'password123' }).expect(200);
  });
});

describe('auth during database errors', () => {
  test('a database failure while checking the session returns 503 and does not clear the cookie', async () => {
    const { app } = buildApp();
    const { agent } = await registerAgent(app);
    const spy = jest.spyOn(User, 'findById').mockImplementation(() => {
      const err = new Error('connection pool cleared');
      err.name = 'MongoNetworkError';
      throw err;
    });
    try {
      const res = await agent.get('/api/auth/me');
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('DATABASE_UNAVAILABLE');
      const setCookie = (res.headers['set-cookie'] || []).join(';');
      expect(setCookie).not.toMatch(/rl_token=;/);
    } finally {
      spy.mockRestore();
    }
    await agent.get('/api/auth/me').expect(200);
  });
});

describe('AI route', () => {
  test('AI requests also count against the analysis limiter', async () => {
    const { app } = buildApp({ env: { RATE_LIMIT_ANALYSIS_POINTS: '1', RATE_LIMIT_AI_POINTS: '50', GEMINI_API_KEY: 'k' } });
    await request(app).post('/api/ai/octo/demo').send({ action: 'explain' }).expect(200);
    const res = await request(app).post('/api/ai/octo/demo').send({ action: 'explain' });
    expect(res.status).toBe(429);
  });
});
