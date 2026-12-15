'use strict';

const { AppError } = require('../utils/errors');

/** Errors for which serving stale cached data is appropriate. */
function isUpstreamFailure(err) {
  return ['GITHUB_RATE_LIMITED', 'GITHUB_UNAVAILABLE', 'GITHUB_TIMEOUT', 'GITHUB_BAD_RESPONSE', 'GITHUB_FORBIDDEN', 'GITHUB_AUTH_FAILED'].includes(err.code);
}

const PARTIAL_TTL_SEC = 120;
const MIN_FORCED_REFRESH_SEC = 60;
const SECTION_FIELDS = {
  languages: ['languages'],
  contributors: ['contributors', 'contributorsNote'],
  commits: ['commits', 'activity'],
  tree: ['tree'],
  readme: ['readme'],
};

/**
 * When a refresh is partial, keep the previously cached data for the sections
 * that failed (instead of replacing good data with null) and mark them stale.
 */
function mergeWithPrevious(analysis, previous) {
  if (!previous || !analysis.warnings.length) return analysis;
  const merged = { ...analysis, warnings: [] };
  for (const warning of analysis.warnings) {
    const fields = SECTION_FIELDS[warning.section] || [];
    if (fields.length && fields.every((f) => previous[f] !== undefined && previous[f] !== null)) {
      for (const f of fields) merged[f] = previous[f];
      merged.warnings.push({ ...warning, servedFromCache: true });
    } else {
      merged.warnings.push(warning);
    }
  }
  return merged;
}

/**
 * Repository analysis with a shared MongoDB cache:
 *  fresh cache -> return it
 *  missing/expired -> fetch from GitHub (concurrent identical requests in this
 *  process share one fetch) -> store
 *  fetch fails with an upstream error and stale data exists -> return stale data
 */
function createAnalysisService({ githubService, cache, githubClient, logger }) {
  const inFlight = new Map();

  const cacheKey = (owner, repo) => `repo:${owner.toLowerCase()}/${repo.toLowerCase()}`;

  async function refresh(key, owner, repo, previous) {
    if (inFlight.has(key)) return inFlight.get(key);
    const promise = (async () => {
      const analysis = mergeWithPrevious(await githubService.fetchFullAnalysis(owner, repo), previous);
      // Partial results (some sections failed) are cached briefly so they get retried soon.
      const ttl = analysis.warnings.length ? PARTIAL_TTL_SEC : undefined;
      const stored = await cache.set(key, 'repo-analysis', analysis, ttl);
      return { analysis, fetchedAt: stored.fetchedAt };
    })();
    inFlight.set(key, promise);
    try {
      return await promise;
    } finally {
      inFlight.delete(key);
    }
  }

  function meta(extra) {
    return { githubRateLimit: githubClient.getRateLimit(), ...extra };
  }

  /**
   * `forceRefresh` bypasses a fresh cache entry, but never more often than
   * once per MIN_FORCED_REFRESH_SEC per repository, so it cannot be used to
   * burn the server's GitHub quota.
   */
  async function analyze(owner, repo, { forceRefresh = false } = {}) {
    const key = cacheKey(owner, repo);
    let cached = null;
    try {
      cached = await cache.get(key);
    } catch (err) {
      logger.warn('Cache read failed', { key, error: err.message });
    }

    const recentlyFetched = cached && Date.now() - new Date(cached.fetchedAt).getTime() < MIN_FORCED_REFRESH_SEC * 1000;
    if (cached && cached.fresh && (!forceRefresh || recentlyFetched)) {
      return { ...cached.data, meta: meta({ cached: true, stale: false, fetchedAt: cached.fetchedAt }) };
    }

    try {
      const { analysis, fetchedAt } = await refresh(key, owner, repo, cached && cached.data);
      return { ...analysis, meta: meta({ cached: false, stale: false, fetchedAt }) };
    } catch (err) {
      if (cached && isUpstreamFailure(err)) {
        logger.warn('Serving stale analysis after refresh failure', { key, code: err.code });
        return {
          ...cached.data,
          meta: meta({
            cached: true,
            stale: true,
            fetchedAt: cached.fetchedAt,
            staleReason: err.code,
            staleMessage: 'GitHub could not be reached, so this analysis may be outdated.',
          }),
        };
      }
      if (err.code === 'REPO_NOT_FOUND' && cached) {
        await cache.remove(key).catch(() => {});
      }
      throw err instanceof AppError ? err : new AppError(502, 'GITHUB_UNAVAILABLE', 'Could not analyze the repository.');
    }
  }


  return { analyze, cacheKey };
}

module.exports = { createAnalysisService, mergeWithPrevious };
