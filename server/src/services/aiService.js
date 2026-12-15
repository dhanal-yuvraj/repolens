'use strict';

const { AppError, badRequest } = require('../utils/errors');
const { ACTIONS, buildPrompt } = require('./geminiService');

/** Orchestrates AI insights: analysis data -> bounded prompt -> Gemini -> cache. */
function createAiService({ analysisService, gemini, cache, config }) {
  function status() {
    return {
      configured: gemini.isConfigured,
      model: gemini.isConfigured ? gemini.model : null,
      actions: Object.entries(ACTIONS).map(([id, a]) => ({ id, label: a.label })),
    };
  }

  async function insight(owner, repo, action) {
    if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) {
      throw badRequest('Unknown AI action', 'INVALID_AI_ACTION');
    }
    if (!gemini.isConfigured) {
      throw new AppError(503, 'AI_NOT_CONFIGURED', 'AI features are not configured on this server. Repository analysis still works.');
    }

    const analysis = await analysisService.analyze(owner, repo);
    const fullName = analysis.repository.fullName.toLowerCase();
    const key = `ai:${gemini.model}:${fullName}:${action}`;

    const cached = await cache.get(key).catch(() => null);
    if (cached && cached.fresh) {
      return { ...cached.data, cached: true, generatedAt: cached.fetchedAt };
    }

    const prompt = buildPrompt(analysis, action, config.gemini.maxInputChars);
    const result = await gemini.generate(prompt.text);
    const data = {
      action,
      label: ACTIONS[action].label,
      content: result.text,
      truncated: result.finishReason === 'MAX_TOKENS',
      model: gemini.model,
      disclaimer: 'AI-generated from public repository data. It may be incomplete or wrong; verify before relying on it.',
    };
    // Insights built from incomplete or stale data are cached only briefly.
    const incomplete = (analysis.warnings && analysis.warnings.length > 0) || (analysis.meta && analysis.meta.stale);
    const stored = await cache.set(key, 'ai-insight', data, incomplete ? Math.min(300, config.gemini.cacheTtlSec) : config.gemini.cacheTtlSec);
    return { ...data, cached: false, generatedAt: stored.fetchedAt };
  }

  return { status, insight };
}

module.exports = { createAiService };
