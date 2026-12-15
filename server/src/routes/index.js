'use strict';

const express = require('express');
const { asyncHandler: h } = require('../utils/asyncHandler');
const { requireAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const historyController = require('../controllers/historyController');

/**
 * API routes. Expensive or sensitive routes get their own limiter on top of
 * the general limiter applied in app.js.
 */
function createApiRouter({ controllers, limiters, logger }) {
  const { auth, repo, ai, saved } = controllers;
  const limit = (name, opts = {}) => rateLimit(name, limiters[name], { logger, ...opts });
  const router = express.Router();

  // Auth
  router.post('/auth/register', limit('auth'), h(auth.register));
  router.post('/auth/login', limit('auth'), h(auth.login));
  router.post('/auth/logout', h(auth.logout));
  router.get('/auth/me', requireAuth, h(auth.me));

  // Repository analysis (anonymous allowed)
  router.post('/repos/parse', h(repo.parse));
  router.post('/repos/analyze', limit('analysis', { preferUser: true }), h(repo.analyzeByUrl));
  router.get('/repos/:owner/:repo', limit('analysis', { preferUser: true }), h(repo.analyzeByName));

  // AI (anonymous allowed; keyed per user when signed in)
  router.get('/ai/status', h(ai.status));
  // AI requests may trigger a full analysis, so they also count against the analysis budget.
  router.post('/ai/:owner/:repo', limit('ai', { preferUser: true }), limit('analysis', { preferUser: true }), h(ai.insight));

  // Saved repositories (owner-only)
  router.get('/saved', requireAuth, h(saved.list));
  router.get('/saved/check/:owner/:repo', requireAuth, h(saved.check));
  router.post('/saved', requireAuth, limit('mutation', { preferUser: true }), h(saved.create));
  router.delete('/saved/:id', requireAuth, limit('mutation', { preferUser: true }), h(saved.remove));

  // Analysis history (owner-only)
  router.get('/history', requireAuth, h(historyController.list));
  router.delete('/history', requireAuth, limit('mutation', { preferUser: true }), h(historyController.clear));
  router.delete('/history/:id', requireAuth, limit('mutation', { preferUser: true }), h(historyController.remove));

  return router;
}

module.exports = { createApiRouter };
