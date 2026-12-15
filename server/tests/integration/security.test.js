'use strict';

const request = require('supertest');
const { connectTestDb, dropTestDb, resetDb } = require('../helpers/setup');
const { buildApp } = require('../helpers/app');

beforeAll(() => connectTestDb(__filename));
afterAll(dropTestDb);
beforeEach(resetDb);

describe('HTTP security', () => {
  test('sets security headers and hides x-powered-by', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toMatch(/default-src 'none'/);
  });

  test('CORS allows only configured origins', async () => {
    const { app } = buildApp();
    const ok = await request(app).get('/api/ai/status').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const bad = await request(app).get('/api/ai/status').set('Origin', 'https://evil.example');
    expect(bad.status).toBe(403);
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('same-origin requests are accepted even when not in the allowlist', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/api/repos/parse').set('Host', 'repolens.example').set('Origin', 'https://repolens.example').send({ url: 'github.com/a/b' });
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    const spoof = await request(app).post('/api/repos/parse').set('Host', 'repolens.example').set('Origin', 'https://repolens.example.evil.com').send({ url: 'github.com/a/b' });
    expect(spoof.status).toBe(403);
  });

  test('oversized bodies are rejected with 413', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/api/repos/analyze').send({ url: 'x'.repeat(20000) });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test('malformed JSON returns 400 without internals', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/api/repos/analyze').set('Content-Type', 'application/json').send('{"url":');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_JSON');
    expect(JSON.stringify(res.body)).not.toMatch(/SyntaxError|at /);
  });

  test('form-encoded (CSRF-able) mutations are refused', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/api/auth/login').type('form').send('email=a@b.co&password=x');
    expect(res.status).toBe(415);
  });

  test('long overlong URL strings in validation are rejected', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/api/repos/parse').send({ url: `https://github.com/a/${'b'.repeat(500)}` });
    expect(res.status).toBe(400);
  });

  test('unexpected errors become generic 500s', async () => {
    const express = require('express');
    const { errorHandler } = require('../../src/middleware/errorHandler');
    const app = express();
    app.get('/boom', () => {
      throw new Error('secret internal detail at db.js:42');
    });
    app.use(errorHandler({ logger: { error: () => {} } }));
    const res = await request(app).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ success: false, code: 'INTERNAL_ERROR' });
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });
});
