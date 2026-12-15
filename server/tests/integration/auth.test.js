'use strict';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { connectTestDb, dropTestDb, resetDb } = require('../helpers/setup');
const { buildApp, registerAgent } = require('../helpers/app');
const User = require('../../src/models/User');

beforeAll(() => connectTestDb(__filename));
afterAll(dropTestDb);
beforeEach(resetDb);

const env = { RATE_LIMIT_AUTH_POINTS: '50' };

describe('authentication', () => {
  test('register sets an httpOnly SameSite=Strict cookie and hashes the password', async () => {
    const { app } = buildApp({ env });
    const res = await request(app).post('/api/auth/register').send({ email: 'A@Example.com', username: 'alice', password: 'password123' });
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ email: 'a@example.com', username: 'alice' });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/rl_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    const stored = await User.findOne({ email: 'a@example.com' }).select('+passwordHash').lean();
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(stored.passwordHash).not.toContain('password123');
  });

  test('register validates input and rejects duplicates', async () => {
    const { app } = buildApp({ env });
    await request(app).post('/api/auth/register').send({ email: 'bad', username: 'alice', password: 'password123' }).expect(400);
    await request(app).post('/api/auth/register').send({ email: 'a@b.co', username: 'x', password: 'password123' }).expect(400);
    await request(app).post('/api/auth/register').send({ email: 'a@b.co', username: 'alice', password: 'short1' }).expect(400);
    await request(app).post('/api/auth/register').send({ email: 'a@b.co', username: 'alice', password: 'nodigitshere' }).expect(400);
    await request(app).post('/api/auth/register').send({ email: 'a@b.co', username: 'alice', password: 'password123' }).expect(201);
    const dup = await request(app).post('/api/auth/register').send({ email: 'A@B.co', username: 'other', password: 'password123' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('EMAIL_TAKEN');
  });

  test('login, me, logout flow', async () => {
    const { app } = buildApp({ env });
    await registerAgent(app, { email: 'bob@example.com', username: 'bob' });
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: 'bob@example.com', password: 'wrongpass1' }).expect(401);
    const login = await agent.post('/api/auth/login').send({ email: 'BOB@example.com', password: 'password123' });
    expect(login.status).toBe(200);
    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.data.user.email).toBe('bob@example.com');
    expect(me.body.data.stats).toEqual({ savedCount: 0, historyCount: 0 });
    await agent.post('/api/auth/logout').send({}).expect(200);
    await agent.get('/api/auth/me').expect(401);
  });

  test('logout revokes the token server-side (stolen copy stops working)', async () => {
    const { app } = buildApp({ env });
    const { agent, cookie } = await registerAgent(app);
    await agent.post('/api/auth/logout').send({}).expect(200);
    const replay = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('TOKEN_REVOKED');
  });

  test('unknown email and wrong password give the same error', async () => {
    const { app } = buildApp({ env });
    await registerAgent(app);
    const a = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'password123' });
    const b = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: 'nope12345' });
    expect(a.status).toBe(401);
    expect(a.body.message).toBe(b.body.message);
    expect(a.body.code).toBe('INVALID_CREDENTIALS');
  });

  test('NoSQL injection in login is rejected', async () => {
    const { app } = buildApp({ env });
    await registerAgent(app);
    const res = await request(app).post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
    const res2 = await request(app).post('/api/auth/login').send({ email: 'user@example.com', password: { $gt: '' } });
    expect(res2.status).toBe(400);
  });

  test.each([
    ['garbage', 'TOKEN_INVALID'],
    [jwt.sign({ sub: '0123456789abcdef01234567', ver: 0 }, 'wrong-secret-wrong-secret-wrong-secret'), 'TOKEN_INVALID'],
    [jwt.sign({ sub: '0123456789abcdef01234567', ver: 0 }, 'x', { algorithm: 'none' }), 'TOKEN_INVALID'],
  ])('invalid tokens are rejected (%#)', async (token, code) => {
    const { app } = buildApp({ env });
    const res = await request(app).get('/api/auth/me').set('Cookie', `rl_token=${token}`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe(code);
  });

  test('expired tokens return TOKEN_EXPIRED', async () => {
    const { app, config } = buildApp({ env });
    const { user } = await registerAgent(app);
    const token = jwt.sign({ sub: user.id, ver: 0, exp: Math.floor(Date.now() / 1000) - 10 }, config.jwt.secret);
    const res = await request(app).get('/api/auth/me').set('Cookie', `rl_token=${token}`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('TOKEN_EXPIRED');
  });

  test('tokens for deleted users are rejected', async () => {
    const { app } = buildApp({ env });
    const { agent } = await registerAgent(app);
    await User.deleteMany({});
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });
});
