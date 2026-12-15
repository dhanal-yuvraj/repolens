'use strict';

const { createGithubClient } = require('../../src/services/githubClient');
const { testConfig } = require('../helpers/setup');
const { json } = require('../helpers/mockGithub');

const logger = { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() };

function client(fetchImpl, overrides) {
  return createGithubClient({ config: testConfig(overrides), logger, fetchImpl });
}

describe('githubClient', () => {
  test('calls the fixed GitHub origin with expected headers', async () => {
    const fetchImpl = jest.fn(async () => json({ ok: true }));
    const c = client(fetchImpl, { GITHUB_TOKEN: 'secret-token' });
    await c.get('/repos/a/b', { query: { per_page: 5 } });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe('https://api.github.com/repos/a/b?per_page=5');
    expect(init.headers.Authorization).toBe('Bearer secret-token');
    expect(init.redirect).toBe('manual');
    expect(c.getRateLimit()).toMatchObject({ limit: 60, remaining: 55 });
  });

  test('omits Authorization without a token', async () => {
    const fetchImpl = jest.fn(async () => json({}));
    await client(fetchImpl).get('/repos/a/b');
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  test('refuses paths that would change the origin', async () => {
    const c = client(jest.fn());
    await expect(c.get('//evil.com/x')).rejects.toThrow();
    await expect(c.get('http://evil.com/x')).rejects.toThrow();
    await expect(c.get('@evil.com/x')).rejects.toThrow();
  });

  test('maps 404 without retrying', async () => {
    const fetchImpl = jest.fn(async () => json({ message: 'Not Found' }, 404));
    await expect(client(fetchImpl).get('/repos/a/b')).rejects.toMatchObject({ status: 404, code: 'REPO_NOT_FOUND' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('maps 403 with exhausted quota to GITHUB_RATE_LIMITED with retry-after', async () => {
    const reset = Math.floor(Date.now() / 1000) + 120;
    const fetchImpl = jest.fn(async () =>
      json({ message: 'API rate limit exceeded' }, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }),
    );
    const c = client(fetchImpl);
    const err = await c.get('/repos/a/b').catch((e) => e);
    expect(err).toMatchObject({ status: 503, code: 'GITHUB_RATE_LIMITED' });
    expect(err.retryAfterSec).toBeGreaterThan(100);
    // Known-exhausted quota short-circuits further calls.
    await expect(c.get('/repos/a/c')).rejects.toMatchObject({ code: 'GITHUB_RATE_LIMITED' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('maps 429 secondary limits using Retry-After', async () => {
    const fetchImpl = jest.fn(async () => json({ message: 'slow down' }, 429, { 'retry-after': '42' }));
    await expect(client(fetchImpl).get('/x')).rejects.toMatchObject({ code: 'GITHUB_RATE_LIMITED', retryAfterSec: 42 });
  });

  test('401 (bad server token) is not retried and does not leak details', async () => {
    const fetchImpl = jest.fn(async () => json({ message: 'Bad credentials' }, 401));
    await expect(client(fetchImpl).get('/x')).rejects.toMatchObject({ status: 502, code: 'GITHUB_AUTH_FAILED' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('retries 5xx with bounded attempts then fails', async () => {
    const fetchImpl = jest.fn(async () => json({ message: 'boom' }, 502));
    await expect(client(fetchImpl, { GITHUB_MAX_RETRIES: '2' }).get('/x')).rejects.toMatchObject({ code: 'GITHUB_UNAVAILABLE' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  test('recovers when a retry succeeds', async () => {
    let n = 0;
    const fetchImpl = jest.fn(async () => (++n === 1 ? json({}, 503) : json({ ok: 1 })));
    await expect(client(fetchImpl).get('/x')).resolves.toMatchObject({ status: 200, data: { ok: 1 } });
  });

  test('timeouts map to GITHUB_TIMEOUT', async () => {
    const fetchImpl = jest.fn(async () => {
      const e = new Error('timed out');
      e.name = 'TimeoutError';
      throw e;
    });
    await expect(client(fetchImpl, { GITHUB_MAX_RETRIES: '0' }).get('/x')).rejects.toMatchObject({ status: 504, code: 'GITHUB_TIMEOUT' });
  });

  test('malformed JSON on success maps to GITHUB_BAD_RESPONSE', async () => {
    const fetchImpl = jest.fn(async () => new Response('<html>', { status: 200 }));
    await expect(client(fetchImpl).get('/x')).rejects.toMatchObject({ code: 'GITHUB_BAD_RESPONSE' });
  });

  test('allowStatuses lets callers handle expected statuses', async () => {
    const fetchImpl = jest.fn(async () => json({ message: 'Git Repository is empty.' }, 409));
    await expect(client(fetchImpl).get('/x', { allowStatuses: [409] })).resolves.toMatchObject({ status: 409 });
  });

  test('limits concurrent upstream requests', async () => {
    let active = 0;
    let peak = 0;
    const fetchImpl = jest.fn(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
      return json({});
    });
    const c = client(fetchImpl, { GITHUB_MAX_CONCURRENCY: '2' });
    await Promise.all(Array.from({ length: 8 }, (_, i) => c.get(`/x/${i}`)));
    expect(peak).toBeLessThanOrEqual(2);
  });
});
