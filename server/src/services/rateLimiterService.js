'use strict';

const { RateLimiterMongo, RateLimiterMemory } = require('rate-limiter-flexible');

/**
 * Creates the application's rate limiters.
 *
 * Every limiter stores counters in one shared MongoDB collection, so all API
 * instances behind the load balancer enforce the same budget per client.
 *
 * Failure policy: if MongoDB is unreachable, rate-limiter-flexible falls back to
 * the `insuranceLimiter`, an in-process limiter with the same limits. Limits
 * therefore stay enforced (per instance, i.e. at most N x limit across N
 * instances) instead of being silently disabled.
 */
function createRateLimiters({ config, mongoClient, dbName }) {
  const make = (name, { points, duration }) => {
    const insuranceLimiter = new RateLimiterMemory({ keyPrefix: `mem_${name}`, points, duration });
    if (!mongoClient) return insuranceLimiter;
    return new RateLimiterMongo({
      storeClient: mongoClient,
      dbName,
      tableName: 'rate_limits',
      keyPrefix: `rl_${name}`,
      points,
      duration,
      insuranceLimiter,
    });
  };

  return {
    general: make('general', config.rateLimit.general),
    analysis: make('analysis', config.rateLimit.analysis),
    ai: make('ai', config.rateLimit.ai),
    auth: make('auth', config.rateLimit.auth),
    loginAccount: make('login_account', config.rateLimit.loginAccount),
    mutation: make('mutation', config.rateLimit.mutation),
  };
}

module.exports = { createRateLimiters };
