'use strict';

const request = require('supertest');
const { connectTestDb, dropTestDb, resetDb } = require('../helpers/setup');
const { buildApp, registerAgent } = require('../helpers/app');
const { createMockGithub, defaultRoutes, demoRepo, json } = require('../helpers/mockGithub');

beforeAll(() => connectTestDb(__filename));
afterAll(dropTestDb);
beforeEach(resetDb);

const env = { RATE_LIMIT_AUTH_POINTS: '50' };

function routesWithMany() {
  const routes = defaultRoutes();
  for (let i = 0; i < 12; i += 1) routes[`/repos/octo/r${i}`] = () => json(demoRepo('octo', `r${i}`));
  return routes;
}

describe('saved repositories', () => {
  test('requires authentication', async () => {
    const { app } = buildApp();
    await request(app).get('/api/saved').expect(401);
    await request(app).post('/api/saved').send({ owner: 'octo', repo: 'demo' }).expect(401);
    await request(app).delete('/api/saved/0123456789abcdef01234567').expect(401);
  });

  test('save, check, list, prevent duplicates, delete', async () => {
    const { app } = buildApp({ env });
    const { agent } = await registerAgent(app);
    const created = await agent.post('/api/saved').send({ owner: 'OCTO', repo: 'Demo' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ fullName: 'octo/demo', stars: 1234 });

    const dup = await agent.post('/api/saved').send({ owner: 'octo', repo: 'demo' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('ALREADY_SAVED');

    const check = await agent.get('/api/saved/check/octo/demo').expect(200);
    expect(check.body.data).toEqual({ saved: true, id: created.body.data.id });

    const list = await agent.get('/api/saved').expect(200);
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.pagination).toMatchObject({ page: 1, total: 1 });

    await agent.delete(`/api/saved/${created.body.data.id}`).expect(200);
    expect((await agent.get('/api/saved')).body.data.items).toHaveLength(0);
  });

  test('saving a non-existent repository returns 404', async () => {
    const { app } = buildApp({ env });
    const { agent } = await registerAgent(app);
    const res = await agent.post('/api/saved').send({ owner: 'octo', repo: 'missing' });
    expect(res.status).toBe(404);
  });

  test('users cannot see or delete each other\'s saved repositories', async () => {
    const { app } = buildApp({ env });
    const alice = await registerAgent(app, { email: 'alice@example.com', username: 'alice' });
    const mallory = await registerAgent(app, { email: 'mallory@example.com', username: 'mallory' });
    const saved = await alice.agent.post('/api/saved').send({ owner: 'octo', repo: 'demo' }).expect(201);

    expect((await mallory.agent.get('/api/saved')).body.data.items).toHaveLength(0);
    const del = await mallory.agent.delete(`/api/saved/${saved.body.data.id}`);
    expect(del.status).toBe(404);
    expect((await alice.agent.get('/api/saved')).body.data.items).toHaveLength(1);
  });

  test('validates ids, input types and pagination', async () => {
    const { app } = buildApp({ env });
    const { agent } = await registerAgent(app);
    expect((await agent.delete('/api/saved/not-an-id')).status).toBe(400);
    expect((await agent.post('/api/saved').send({ owner: { $ne: 1 }, repo: 'x' })).status).toBe(400);
    expect((await agent.post('/api/saved').send({ owner: 'octo', repo: 'demo', note: 'x'.repeat(300) })).status).toBe(400);
    expect((await agent.get('/api/saved?page=abc')).status).toBe(400);
    // The simple query parser never builds nested objects, so operator syntax is inert.
    const injected = await agent.get('/api/saved?page[$gt]=1').expect(200);
    expect(injected.body.data.pagination.page).toBe(1);
  });

  test('paginates results', async () => {
    const { app } = buildApp({ env: { ...env, RATE_LIMIT_MUTATION_POINTS: '100' }, github: createMockGithub(routesWithMany()) });
    const { agent } = await registerAgent(app);
    for (let i = 0; i < 12; i += 1) {
       
      await agent.post('/api/saved').send({ owner: 'octo', repo: `r${i}` }).expect(201);
    }
    const p2 = await agent.get('/api/saved?page=2&limit=5').expect(200);
    expect(p2.body.data.items).toHaveLength(5);
    expect(p2.body.data.pagination).toEqual({ page: 2, limit: 5, total: 12, totalPages: 3 });
    const capped = await agent.get('/api/saved?limit=1000').expect(200);
    expect(capped.body.data.pagination.limit).toBe(50);
  });
});

/** History is written asynchronously after the response; poll instead of sleeping. */
async function waitForHistory(agent, predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await agent.get('/api/history').expect(200);
    if (predicate(res.body.data.items)) return res;
    if (Date.now() > deadline) throw new Error('history was not written in time');
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('analysis history', () => {
  test('analyses by signed-in users are recorded once per repository', async () => {
    const { app } = buildApp({ env });
    const { agent } = await registerAgent(app);
    await agent.get('/api/repos/octo/demo').expect(200);
    await agent.get('/api/repos/octo/demo').expect(200);
    const res = await waitForHistory(agent, (items) => items.length === 1 && items[0].count === 2);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0]).toMatchObject({ fullName: 'octo/demo', count: 2 });
  });

  test('anonymous analyses are not recorded; history requires auth', async () => {
    const { app } = buildApp({ env });
    await request(app).get('/api/repos/octo/demo').expect(200);
    await request(app).get('/api/history').expect(401);
  });

  test('delete and clear are scoped to the owner', async () => {
    const { app } = buildApp({ env });
    const alice = await registerAgent(app, { email: 'alice@example.com', username: 'alice' });
    const bob = await registerAgent(app, { email: 'bob@example.com', username: 'bob' });
    await alice.agent.get('/api/repos/octo/demo').expect(200);
    await bob.agent.get('/api/repos/octo/demo').expect(200);
    await waitForHistory(alice.agent, (items) => items.length === 1);
    await waitForHistory(bob.agent, (items) => items.length === 1);
    const aliceItem = (await alice.agent.get('/api/history')).body.data.items[0];

    expect((await bob.agent.delete(`/api/history/${aliceItem.id}`)).status).toBe(404);
    await bob.agent.delete('/api/history').expect(200);
    expect((await alice.agent.get('/api/history')).body.data.items).toHaveLength(1);
    await alice.agent.delete(`/api/history/${aliceItem.id}`).expect(200);
    expect((await alice.agent.get('/api/history')).body.data.items).toHaveLength(0);
  });
});
