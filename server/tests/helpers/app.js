'use strict';

const request = require('supertest');
const { createApp } = require('../../src/app');
const { createLogger } = require('../../src/utils/logger');
const { testConfig } = require('./setup');
const { createMockGithub } = require('./mockGithub');
const { createMockGemini } = require('./mockGemini');

function buildApp({ env = {}, github = createMockGithub(), gemini = createMockGemini(), state } = {}) {
  const config = testConfig(env);
  const app = createApp({
    config,
    logger: createLogger({ level: 'silent' }),
    githubFetch: github.fetchImpl,
    geminiFetch: gemini.fetchImpl,
    state,
  });
  return { app, config, github, gemini };
}

/** Register a user and return a supertest agent carrying the auth cookie. */
async function registerAgent(app, { email = 'user@example.com', username = 'user1', password = 'password123' } = {}) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ email, username, password });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, user: res.body.data.user, cookie: res.headers['set-cookie'] };
}

module.exports = { buildApp, registerAgent };
