'use strict';

const { AppError } = require('../utils/errors');
const { createSemaphore } = require('../utils/semaphore');

const RETRYABLE_STATUS = new Set([500, 502, 503, 504]);
const REDIRECT_STATUS = new Set([301, 302, 307, 308]);
const MAX_REDIRECTS = 2;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Read GitHub's rate-limit headers into a plain object (or null if absent). */
function readRateLimit(headers) {
  const remaining = headers.get('x-ratelimit-remaining');
  if (remaining === null) return null;
  const reset = Number.parseInt(headers.get('x-ratelimit-reset') || '0', 10);
  return {
    limit: Number.parseInt(headers.get('x-ratelimit-limit') || '0', 10),
    remaining: Number.parseInt(remaining, 10),
    resetAt: reset ? new Date(reset * 1000).toISOString() : null,
    resource: headers.get('x-ratelimit-resource') || 'core',
  };
}

function secondsUntil(isoDate, fallback = 60) {
  if (!isoDate) return fallback;
  return Math.max(1, Math.ceil((new Date(isoDate).getTime() - Date.now()) / 1000));
}

/** True when a 403/429 response is a primary or secondary rate limit. */
function isRateLimitResponse(status, headers, body) {
  if (status === 429) return true;
  if (status !== 403) return false;
  const message = body && typeof body.message === 'string' ? body.message : '';
  return headers.get('x-ratelimit-remaining') === '0' || headers.get('retry-after') !== null || /rate limit/i.test(message);
}

function rateLimitedError(retryAfterSec) {
  return new AppError(503, 'GITHUB_RATE_LIMITED', 'GitHub API rate limit reached. Please try again later.', {
    retryAfterSec,
  });
}

/**
 * Low-level GitHub REST client.
 *
 * SSRF protection: callers pass a *path* only (built from validated owner/repo
 * values). The origin is fixed from server configuration and every request URL
 * is checked to still be on that origin before fetching.
 */
function createGithubClient({ config, logger, fetchImpl = (...args) => fetch(...args) }) {
  const { apiBaseUrl, token, timeoutMs, maxRetries, maxConcurrency } = config.github;
  const origin = new URL(apiBaseUrl).origin;
  const limit = createSemaphore(maxConcurrency);
  // Last known core quota for this process. Used to avoid calling GitHub when
  // we already know the quota is exhausted.
  let lastRateLimit = null;

  function buildUrl(path, query) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
      throw new Error('GitHub path must be an absolute path');
    }
    const url = new URL(`${apiBaseUrl}${path}`);
    if (url.origin !== origin) throw new Error('Refusing to call a non-GitHub origin');
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
    return url;
  }

  function mapErrorResponse(status, headers, body) {
    const rate = readRateLimit(headers);
    const retryAfter = Number.parseInt(headers.get('retry-after') || '', 10);
    if (isRateLimitResponse(status, headers, body)) {
      return rateLimitedError(Number.isFinite(retryAfter) ? retryAfter : secondsUntil(rate?.resetAt));
    }
    if (status === 404) return new AppError(404, 'REPO_NOT_FOUND', 'Repository not found. It may be private, renamed, or deleted.');
    if (status === 451) return new AppError(451, 'REPO_UNAVAILABLE', 'Repository access is blocked for legal reasons.');
    if (status === 401) {
      logger.warn('GitHub rejected the configured token (401)');
      return new AppError(502, 'GITHUB_AUTH_FAILED', 'The server could not authenticate with GitHub.');
    }
    if (status === 403) return new AppError(502, 'GITHUB_FORBIDDEN', 'GitHub refused the request.');
    if (status === 422) return new AppError(422, 'GITHUB_UNPROCESSABLE', 'GitHub could not process this repository request.');
    return new AppError(502, 'GITHUB_UNAVAILABLE', 'GitHub is currently unavailable. Please try again later.');
  }

  async function attempt(url, accept) {
    const headers = {
      Accept: accept,
      'User-Agent': 'RepoLens',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetchImpl(url, {
      method: 'GET',
      headers,
      // Redirects are handled manually below so we can refuse any that leave the GitHub origin.
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response;
  }

  /**
   * GET a GitHub API path. `allowStatuses` lists non-2xx statuses that callers
   * want to handle themselves (e.g. 404 for "no README", 409 for empty repos).
   */
  async function get(path, { query, accept = 'application/vnd.github+json', allowStatuses = [] } = {}) {
    if (lastRateLimit && lastRateLimit.remaining === 0 && lastRateLimit.resource === 'core') {
      const wait = secondsUntil(lastRateLimit.resetAt, 0);
      if (wait > 0 && new Date(lastRateLimit.resetAt).getTime() > Date.now()) throw rateLimitedError(wait);
    }

    let url = buildUrl(path, query);
    return limit(async () => {
      let lastError;
      let redirects = 0;
      const startedAt = Date.now();
      for (let i = 0; i <= maxRetries; i += 1) {
        // Overall deadline: no new retry once one full timeout's worth of time has passed.
        if (i > 0 && Date.now() - startedAt > timeoutMs) break;
        if (i > 0) await sleep(Math.min(4000, 250 * 2 ** (i - 1)) + Math.floor(Math.random() * 100));
        let response;
        try {
          response = await attempt(url, accept);
        } catch (err) {
          const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
          lastError = timedOut
            ? new AppError(504, 'GITHUB_TIMEOUT', 'GitHub took too long to respond.')
            : new AppError(502, 'GITHUB_UNAVAILABLE', 'Could not reach GitHub. Please try again later.');
          logger.warn('GitHub request failed', { path: url.pathname, attempt: i + 1, error: err.name });
          continue; // network errors and timeouts are retryable
        }

        // Renamed/transferred repositories answer with a redirect to the new location.
        if (REDIRECT_STATUS.has(response.status)) {
          const location = response.headers.get('location');
          let next;
          try {
            next = location ? new URL(location, url) : null;
          } catch {
            next = null;
          }
          if (!next || next.origin !== origin || redirects >= MAX_REDIRECTS) {
            throw new AppError(502, 'GITHUB_BAD_RESPONSE', 'GitHub returned an unexpected redirect.');
          }
          redirects += 1;
          url = next;
          i -= 1; // following a redirect is not a retry
          continue;
        }

        const rate = readRateLimit(response.headers);
        if (rate && rate.resource === 'core') lastRateLimit = rate;

        if (response.status === 204) return { status: 204, data: null, rateLimit: rate };

        let body = null;
        const text = await response.text();
        if (text) {
          try {
            body = JSON.parse(text);
          } catch {
            if (response.ok) {
              throw new AppError(502, 'GITHUB_BAD_RESPONSE', 'GitHub returned an unexpected response.');
            }
          }
        }

        // A rate limit is never an "expected" status, even if the caller allows 403.
        if (!response.ok && isRateLimitResponse(response.status, response.headers, body)) {
          throw mapErrorResponse(response.status, response.headers, body);
        }
        if (response.ok || allowStatuses.includes(response.status)) {
          return { status: response.status, data: body, rateLimit: rate };
        }

        if (RETRYABLE_STATUS.has(response.status)) {
          lastError = mapErrorResponse(response.status, response.headers, body);
          logger.warn('GitHub returned a retryable error', { path: url.pathname, status: response.status, attempt: i + 1 });
          continue;
        }
        // 4xx (auth, not found, validation, rate limits) are never retried.
        throw mapErrorResponse(response.status, response.headers, body);
      }
      throw lastError;
    });
  }

  return {
    get,
    getRateLimit: () => lastRateLimit,
    isAuthenticated: Boolean(token),
  };
}

module.exports = { createGithubClient, readRateLimit };
