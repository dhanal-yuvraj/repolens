'use strict';

const { parseRepoUrl, validateOwnerRepo } = require('../validators/repoValidators');
const { sendSuccess } = require('../utils/respond');
const historyService = require('../services/historyService');

function createRepoController({ analysisService, logger }) {
  async function respondWithAnalysis(req, res, owner, repo) {
    // Only signed-in users may bypass the cache (and analysisService throttles it further).
    const forceRefresh = req.query.refresh === 'true' && Boolean(req.user);
    const analysis = await analysisService.analyze(owner, repo, { forceRefresh });
    if (req.user) {
      // History is best-effort: a failure here must not fail the analysis.
      historyService.record(req.user.id, analysis.repository).catch((err) =>
        logger.warn('Failed to record history', { requestId: req.id, error: err.message }),
      );
    }
    sendSuccess(res, analysis, analysis.meta.stale ? 'Showing cached analysis (may be outdated)' : 'Repository analysis completed');
  }

  /** POST /api/repos/analyze  { url } */
  async function analyzeByUrl(req, res) {
    const { owner, repo } = parseRepoUrl(req.body?.url);
    await respondWithAnalysis(req, res, owner, repo);
  }

  /** GET /api/repos/:owner/:repo */
  async function analyzeByName(req, res) {
    const { owner, repo } = validateOwnerRepo(req.params.owner, req.params.repo);
    await respondWithAnalysis(req, res, owner, repo);
  }

  /** POST /api/repos/parse  { url } -> { owner, repo } (validation only, no GitHub call) */
  function parse(req, res) {
    sendSuccess(res, parseRepoUrl(req.body?.url), 'Valid repository URL');
  }

  return { analyzeByUrl, analyzeByName, parse };
}

module.exports = { createRepoController };
