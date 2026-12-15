'use strict';

const { loadConfig, parseTrustProxy } = require('../../src/config');

describe('config', () => {
  test('defaults are sensible and match the suggested limits', () => {
    const c = loadConfig({ NODE_ENV: 'development' });
    expect(c.rateLimit.general).toEqual({ points: 100, duration: 900 });
    expect(c.rateLimit.analysis).toEqual({ points: 20, duration: 900 });
    expect(c.rateLimit.ai).toEqual({ points: 5, duration: 60 });
    expect(c.rateLimit.auth).toEqual({ points: 5, duration: 900 });
    expect(c.trustProxy).toBe(false);
    expect(c.github.apiBaseUrl).toBe('https://api.github.com');
    expect(c.exposeInstanceId).toBe(false);
  });

  test('rate limits are configurable through env', () => {
    const c = loadConfig({ RATE_LIMIT_AI_POINTS: '2', RATE_LIMIT_AI_DURATION_SEC: '30' });
    expect(c.rateLimit.ai).toEqual({ points: 2, duration: 30 });
  });

  test('invalid numeric env values fail fast', () => {
    expect(() => loadConfig({ RATE_LIMIT_AI_POINTS: 'abc' })).toThrow(/RATE_LIMIT_AI_POINTS/);
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT/);
  });

  test('production requires a strong JWT secret', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
    expect(loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32) }).cookieSecure).toBe(true);
  });

  test('trust proxy parsing refuses "true"', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('10.0.0.1, 10.0.0.2')).toEqual(['10.0.0.1', '10.0.0.2']);
    expect(() => parseTrustProxy('true')).toThrow(/not allowed/);
  });

  test('upstream base URL must be http(s)', () => {
    expect(() => loadConfig({ GITHUB_API_BASE_URL: 'file:///etc' })).toThrow();
  });
});
