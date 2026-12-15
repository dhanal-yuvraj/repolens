'use strict';

/**
 * Centralised, validated configuration. Every tunable value comes from the
 * environment; nothing secret is hardcoded. Call `loadConfig()` with a custom
 * env object in tests.
 */

function int(env, name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Invalid value for ${name}: expected integer between ${min} and ${max}`);
  }
  return value;
}

function bool(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

function str(env, name, fallback = '') {
  const raw = env[name];
  return raw === undefined || raw === '' ? fallback : String(raw).trim();
}

/**
 * Express `trust proxy` setting. We deliberately do NOT default to `true`:
 * - unset / "false"       -> trust nothing (direct exposure, `npm run dev`)
 * - a number ("1")        -> trust that many hops (Docker: exactly one NGINX hop)
 * - a list of IPs/subnets -> trust only those proxies
 */
function parseTrustProxy(raw) {
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') {
    throw new Error('TRUST_PROXY=true is not allowed: it lets any client spoof X-Forwarded-For. Use a hop count or proxy addresses.');
  }
  if (/^\d+$/.test(raw)) return Number.parseInt(raw, 10);
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

function upstreamUrl(env, name, fallback) {
  const value = str(env, name, fallback).replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid URL in ${name}`);
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error(`${name} must use http or https`);
  }
  return value;
}

function limiter(env, prefix, points, durationSec) {
  return {
    points: int(env, `${prefix}_POINTS`, points, { min: 1 }),
    duration: int(env, `${prefix}_DURATION_SEC`, durationSec, { min: 1 }),
  };
}

function loadConfig(env = process.env) {
  const nodeEnv = str(env, 'NODE_ENV', 'development');
  const isProduction = nodeEnv === 'production';

  const jwtSecret = str(env, 'JWT_SECRET');
  if (jwtSecret && jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  if (!jwtSecret && !['development', 'test'].includes(nodeEnv)) {
    throw new Error('JWT_SECRET must be set (at least 32 characters) unless NODE_ENV is development or test');
  }

  const githubApiBaseUrl = upstreamUrl(env, 'GITHUB_API_BASE_URL', 'https://api.github.com');
  const geminiApiBaseUrl = upstreamUrl(env, 'GEMINI_API_BASE_URL', 'https://generativelanguage.googleapis.com');
  // In production, credentials must only travel over HTTPS. The Docker test overlay
  // (mock upstream over plain HTTP) opts out explicitly with ALLOW_INSECURE_UPSTREAM.
  if (isProduction && !bool(env, 'ALLOW_INSECURE_UPSTREAM', false)) {
    for (const [name, value] of [['GITHUB_API_BASE_URL', githubApiBaseUrl], ['GEMINI_API_BASE_URL', geminiApiBaseUrl]]) {
      if (!value.startsWith('https://')) throw new Error(`${name} must use https in production`);
    }
  }

  return Object.freeze({
    nodeEnv,
    isProduction,
    isTest: nodeEnv === 'test',
    port: int(env, 'PORT', 5000, { min: 1, max: 65535 }),
    instanceId: str(env, 'INSTANCE_ID', `api-${process.pid}`),
    // Only enable in dev/test or the LB test stack; hides topology in production.
    exposeInstanceId: bool(env, 'EXPOSE_INSTANCE_ID', false),
    trustProxy: parseTrustProxy(str(env, 'TRUST_PROXY')),
    corsOrigins: str(env, 'CORS_ORIGINS', 'http://localhost:5173')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    logLevel: str(env, 'LOG_LEVEL', nodeEnv === 'test' ? 'silent' : 'info'),

    mongoUri: str(env, 'MONGO_URI', 'mongodb://127.0.0.1:27017/repolens'),

    jwt: {
      // Without JWT_SECRET (development/test only) each process gets a random secret:
      // nothing forgeable is shipped, at the cost of sessions not surviving a restart.
      secret: jwtSecret || require('node:crypto').randomBytes(48).toString('base64url'),
      usingFallbackSecret: !jwtSecret,
      expiresInSec: int(env, 'JWT_EXPIRES_IN_SEC', 60 * 60 * 24 * 7, { min: 60 }),
    },
    cookieSecure: bool(env, 'COOKIE_SECURE', isProduction),

    github: {
      token: str(env, 'GITHUB_TOKEN'),
      apiBaseUrl: githubApiBaseUrl,
      usingCustomBaseUrl: githubApiBaseUrl !== 'https://api.github.com',
      timeoutMs: int(env, 'GITHUB_TIMEOUT_MS', 10000, { min: 500 }),
      maxRetries: int(env, 'GITHUB_MAX_RETRIES', 2, { min: 0, max: 5 }),
      maxConcurrency: int(env, 'GITHUB_MAX_CONCURRENCY', 8, { min: 1, max: 100 }),
      maxTreeEntries: int(env, 'GITHUB_MAX_TREE_ENTRIES', 5000, { min: 100 }),
      maxReadmeBytes: int(env, 'GITHUB_MAX_README_BYTES', 200000, { min: 1000 }),
    },

    gemini: {
      apiKey: str(env, 'GEMINI_API_KEY'),
      apiBaseUrl: geminiApiBaseUrl,
      model: str(env, 'GEMINI_MODEL', 'gemini-3.5-flash-lite'),
      // Measured 2026-12-15 on a full repository prompt: gemini-3.5-flash took 22–88 s under
      // load, gemini-3.5-flash-lite ~3 s. The deadline covers one retry on 500/503.
      timeoutMs: int(env, 'GEMINI_TIMEOUT_MS', 75000, { min: 1000 }),
      maxInputChars: int(env, 'GEMINI_MAX_INPUT_CHARS', 24000, { min: 2000 }),
      cacheTtlSec: int(env, 'AI_CACHE_TTL_SEC', 60 * 60 * 24, { min: 0 }),
    },

    cache: {
      ttlSec: int(env, 'CACHE_TTL_SEC', 60 * 30, { min: 0 }),
      // How long stale entries are kept for "serve stale on upstream failure".
      staleRetentionSec: int(env, 'CACHE_STALE_RETENTION_SEC', 60 * 60 * 24 * 7, { min: 0 }),
    },

    rateLimit: {
      general: limiter(env, 'RATE_LIMIT_GENERAL', 100, 15 * 60),
      analysis: limiter(env, 'RATE_LIMIT_ANALYSIS', 20, 15 * 60),
      ai: limiter(env, 'RATE_LIMIT_AI', 5, 60),
      auth: limiter(env, 'RATE_LIMIT_AUTH', 5, 15 * 60),
      // Failed logins per account (email), independent of client IP.
      loginAccount: limiter(env, 'RATE_LIMIT_LOGIN_ACCOUNT', 10, 15 * 60),
      mutation: limiter(env, 'RATE_LIMIT_MUTATION', 60, 15 * 60),
    },

    shutdownTimeoutMs: int(env, 'SHUTDOWN_TIMEOUT_MS', 10000, { min: 1000 }),
    // Behind a load balancer: after closing the listener, keep the process (and the
    // container's IP) alive this long so the balancer sees fast "connection refused"
    // instead of connect timeouts to a vanished IP. 0 = exit as soon as drained.
    shutdownDrainMs: int(env, 'SHUTDOWN_DRAIN_MS', 0, { min: 0, max: 60000 }),
  });
}

module.exports = { loadConfig, parseTrustProxy };
