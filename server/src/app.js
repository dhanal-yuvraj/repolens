'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');

const { createLogger } = require('./utils/logger');
const { requestContext } = require('./middleware/requestContext');
const { optionalAuth } = require('./middleware/auth');
const { rateLimit } = require('./middleware/rateLimit');
const { requireJsonForMutations } = require('./middleware/security');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { createApiRouter } = require('./routes');

const { createGithubClient } = require('./services/githubClient');
const { createGithubService } = require('./services/githubService');
const { createCacheService } = require('./services/cacheService');
const { createAnalysisService } = require('./services/analysisService');
const { createGeminiService } = require('./services/geminiService');
const { createAiService } = require('./services/aiService');
const { createAuthService } = require('./services/authService');
const { createRateLimiters } = require('./services/rateLimiterService');

const { createHealthController } = require('./controllers/healthController');
const { createAuthController } = require('./controllers/authController');
const { createRepoController } = require('./controllers/repoController');
const { createAiController } = require('./controllers/aiController');
const { createSavedController } = require('./controllers/savedController');

function isSameOrigin(origin, host) {
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Build the Express app. All dependencies are injectable so tests can supply
 * mocked fetch implementations for GitHub/Gemini. Requires an open mongoose
 * connection (rate limiters bind to its client).
 */
function createApp({ config, logger = createLogger({ level: config.logLevel }), githubFetch, geminiFetch, state = { shuttingDown: false } }) {
  const githubClient = createGithubClient({ config, logger, fetchImpl: githubFetch });
  const githubService = createGithubService({ client: githubClient, config });
  const cache = createCacheService({ config, logger });
  const analysisService = createAnalysisService({ githubService, cache, githubClient, logger });
  const gemini = createGeminiService({ config, logger, fetchImpl: geminiFetch });
  const aiService = createAiService({ analysisService, gemini, cache, config });
  const authService = createAuthService({ config });

  const conn = mongoose.connection;
  const limiters = createRateLimiters({
    config,
    mongoClient: conn.readyState === 1 ? conn.getClient() : null,
    dbName: conn.name,
  });

  const controllers = {
    health: createHealthController({ config, state }),
    auth: createAuthController({ authService, loginLimiter: limiters.loginAccount }),
    repo: createRepoController({ analysisService, logger }),
    ai: createAiController({ aiService }),
    saved: createSavedController({ analysisService }),
  };

  const app = express();
  app.disable('x-powered-by');
  // Only trust the configured proxy hops so X-Forwarded-For cannot be spoofed.
  app.set('trust proxy', config.trustProxy);
  app.set('query parser', 'simple'); // no nested objects from query strings

  app.use(requestContext({ logger, config }));
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      frameguard: { action: 'deny' }, // matches the gateway's X-Frame-Options
    }),
  );

  // Health checks: before CORS/rate limits so orchestrators and NGINX are never throttled.
  app.get('/api/health', controllers.health.health);
  app.get('/api/ready', controllers.health.ready);

  const corsBase = {
    credentials: true,
    methods: ['GET', 'POST', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-Request-Id'],
    exposedHeaders: ['Retry-After', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'X-Request-Id'],
    maxAge: 600,
  };
  app.use(
    '/api',
    cors((req, cb) => {
      const origin = req.get('origin');
      // No Origin: non-browser client or same-origin GET. Same host: same-origin request
      // (browsers send Origin on same-origin POSTs). Otherwise the allowlist decides.
      if (!origin || isSameOrigin(origin, req.get('host')) || config.corsOrigins.includes(origin)) {
        return cb(null, { ...corsBase, origin: Boolean(origin) && config.corsOrigins.includes(origin) ? origin : false });
      }
      return cb(new Error('CORS_NOT_ALLOWED'));
    }),
  );
  app.use('/api', rateLimit('general', limiters.general, { logger }));
  app.use('/api', requireJsonForMutations);
  app.use(express.json({ limit: '10kb', strict: true }));
  app.use(cookieParser());
  app.use('/api', optionalAuth({ authService }));
  app.use('/api', createApiRouter({ controllers, limiters, logger }));

  app.use(notFoundHandler);
  app.use(errorHandler({ logger }));

  app.locals.services = { githubClient, analysisService, aiService, authService, limiters };
  return app;
}

module.exports = { createApp };
