'use strict';

const request = require('supertest');
const { connectTestDb, dropTestDb, resetDb } = require('../helpers/setup');
const { buildApp } = require('../helpers/app');
const { createMockGithub, defaultRoutes, json } = require('../helpers/mockGithub');
const CacheEntry = require('../../src/models/CacheEntry');

beforeAll(() => connectTestDb(__filename));
afterAll(dropTestDb);
beforeEach(resetDb);

const analyze = (app, url) => request(app).post('/api/repos/analyze').send({ url });

describe('repository analysis', () => {
  test('analyzes a repository by URL with all sections', async () => {
    const { app } = buildApp();
    const res = await analyze(app, 'https://github.com/octo/demo');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, message: 'Repository analysis completed' });
    const d = res.body.data;
    expect(d.repository).toMatchObject({ fullName: 'octo/demo', stars: 1234, forks: 56, watchers: 78, openIssues: 9, defaultBranch: 'main' });
    expect(d.languages[0]).toMatchObject({ name: 'JavaScript', percent: 75 });
    expect(d.contributors).toHaveLength(2);
    expect(d.contributors[1].avatarUrl).toBeNull();
    expect(d.commits[0]).toMatchObject({ title: 'Commit 1', shortSha: expect.any(String) });
    expect(d.tree.entries).toHaveLength(4);
    expect(d.readme.content).toContain('Hello **world**');
    expect(d.activity.sampleSize).toBe(3);
    expect(d.meta).toMatchObject({ cached: false, stale: false });
    expect(d.meta.githubRateLimit).toMatchObject({ remaining: 55 });
  });

  test('GET /api/repos/:owner/:repo works and uses the cache on repeat', async () => {
    const github = createMockGithub();
    const { app } = buildApp({ github });
    await request(app).get('/api/repos/octo/demo').expect(200);
    const callsAfterFirst = github.calls.length;
    const res = await request(app).get('/api/repos/octo/demo').expect(200);
    expect(res.body.data.meta.cached).toBe(true);
    expect(github.calls.length).toBe(callsAfterFirst); // no upstream calls
  });

  test('concurrent identical requests share one upstream fetch', async () => {
    const github = createMockGithub();
    const { app } = buildApp({ github });
    const responses = await Promise.all([1, 2, 3].map(() => request(app).get('/api/repos/octo/demo').expect(200)));
    // All three were answered by the same live fetch (none came from the Mongo cache).
    for (const res of responses) expect(res.body.data.meta.cached).toBe(false);
    expect(github.calls.filter((c) => c.path === '/repos/octo/demo')).toHaveLength(1);
  });

  test('expired cache is refreshed', async () => {
    const github = createMockGithub();
    const { app } = buildApp({ github });
    await request(app).get('/api/repos/octo/demo').expect(200);
    await CacheEntry.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await request(app).get('/api/repos/octo/demo').expect(200);
    expect(res.body.data.meta.cached).toBe(false);
    expect(github.calls.filter((c) => c.path === '/repos/octo/demo')).toHaveLength(2);
  });

  test('serves stale data with a flag when GitHub fails during refresh', async () => {
    const routes = defaultRoutes();
    const github = createMockGithub(routes);
    const { app } = buildApp({ github });
    await request(app).get('/api/repos/octo/demo').expect(200);
    await CacheEntry.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    routes['/repos/octo/demo'] = () => json({ message: 'down' }, 503);
    const res = await request(app).get('/api/repos/octo/demo').expect(200);
    expect(res.body.data.meta).toMatchObject({ cached: true, stale: true, staleReason: 'GITHUB_UNAVAILABLE' });
    expect(res.body.message).toMatch(/outdated/);
  });

  test('upstream failure without cache returns a clean 502', async () => {
    const routes = defaultRoutes();
    routes['/repos/octo/demo'] = () => json({ message: 'down' }, 500);
    const { app } = buildApp({ github: createMockGithub(routes) });
    const res = await request(app).get('/api/repos/octo/demo');
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ success: false, code: 'GITHUB_UNAVAILABLE' });
    expect(JSON.stringify(res.body)).not.toMatch(/stack|at .*\.js/);
  });

  test('GitHub rate limit is surfaced with Retry-After', async () => {
    const routes = defaultRoutes();
    routes['/repos/octo/demo'] = () =>
      json({ message: 'API rate limit exceeded' }, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) });
    const { app } = buildApp({ github: createMockGithub(routes) });
    const res = await request(app).get('/api/repos/octo/demo');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ code: 'GITHUB_RATE_LIMITED', message: expect.stringMatching(/rate limit/i) });
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(500);
  });

  test('unknown / deleted repository returns 404', async () => {
    const { app } = buildApp();
    const res = await analyze(app, 'https://github.com/octo/missing');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('REPO_NOT_FOUND');
  });

  test('invalid and non-GitHub URLs never reach GitHub', async () => {
    const github = createMockGithub();
    const { app } = buildApp({ github, env: { RATE_LIMIT_ANALYSIS_POINTS: '100' } });
    for (const url of ['https://gitlab.com/a/b', 'http://127.0.0.1:27017/x/y', 'https://github.com/only-owner', 'nonsense', 'https://github.com.evil.io/a/b']) {
       
      const res = await analyze(app, url);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    }
    const invalidParam = await request(app).get('/api/repos/-bad-/repo');
    expect(invalidParam.status).toBe(400);
    expect(github.calls).toHaveLength(0);
  });

  test('NoSQL-style payloads are rejected by validation', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/api/repos/analyze').send({ url: { $gt: '' } });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_URL');
  });

  test('POST /api/repos/parse validates without calling GitHub', async () => {
    const github = createMockGithub();
    const { app } = buildApp({ github });
    const res = await request(app).post('/api/repos/parse').send({ url: 'github.com/facebook/react' }).expect(200);
    expect(res.body.data).toEqual({ owner: 'facebook', repo: 'react' });
    expect(github.calls).toHaveLength(0);
  });

  test('partial upstream failures are reported as warnings', async () => {
    const routes = defaultRoutes();
    routes['/repos/octo/demo/languages'] = () => json({ message: 'boom' }, 500);
    const { app } = buildApp({ github: createMockGithub(routes) });
    const res = await request(app).get('/api/repos/octo/demo').expect(200);
    expect(res.body.data.languages).toBeNull();
    expect(res.body.data.warnings).toEqual([expect.objectContaining({ section: 'languages', code: 'GITHUB_UNAVAILABLE' })]);
  });
});
