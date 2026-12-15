'use strict';

const { RateLimiterRes } = require('rate-limiter-flexible');
const { AppError } = require('../utils/errors');

const MESSAGES = {
  general: 'Too many requests. Please slow down.',
  analysis: 'Too many repository analyses. Please wait before analyzing more repositories.',
  ai: 'Too many AI requests. Please wait a minute before trying again.',
  auth: 'Too many authentication attempts. Please try again later.',
  mutation: 'Too many changes. Please try again later.',
};

/** Key by user id when signed in and `preferUser` is set, otherwise by client IP. */
function clientKey(req, preferUser) {
  if (preferUser && req.user) return `user:${req.user.id}`;
  return `ip:${req.ip}`;
}

function setHeaders(res, points, result) {
  res.set('RateLimit-Limit', String(points));
  res.set('RateLimit-Remaining', String(Math.max(0, result.remainingPoints)));
  res.set('RateLimit-Reset', String(Math.ceil(result.msBeforeNext / 1000)));
}

/**
 * Express middleware around a rate-limiter-flexible limiter.
 * - Limit exceeded -> 429 + Retry-After.
 * - Limiter (and its insurance) failing -> 503: fail closed, never unlimited.
 */
function rateLimit(name, limiter, { logger, preferUser = false } = {}) {
  return async (req, res, next) => {
    try {
      const result = await limiter.consume(clientKey(req, preferUser));
      setHeaders(res, limiter.points, result);
      return next();
    } catch (err) {
      if (err instanceof RateLimiterRes) {
        const retryAfterSec = Math.max(1, Math.ceil(err.msBeforeNext / 1000));
        setHeaders(res, limiter.points, err);
        return next(new AppError(429, 'RATE_LIMITED', MESSAGES[name] || MESSAGES.general, { retryAfterSec, details: { limiter: name } }));
      }
      logger?.error('Rate limiter unavailable', { limiter: name, error: err && err.message });
      return next(new AppError(503, 'RATE_LIMITER_UNAVAILABLE', 'Service temporarily unavailable. Please try again shortly.', { retryAfterSec: 30 }));
    }
  };
}

module.exports = { rateLimit, clientKey };
