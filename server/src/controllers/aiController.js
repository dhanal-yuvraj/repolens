'use strict';

const { validateOwnerRepo } = require('../validators/repoValidators');
const { sendSuccess } = require('../utils/respond');

function createAiController({ aiService }) {
  function status(req, res) {
    sendSuccess(res, aiService.status());
  }

  async function insight(req, res) {
    const { owner, repo } = validateOwnerRepo(req.params.owner, req.params.repo);
    const result = await aiService.insight(owner, repo, req.body?.action);
    sendSuccess(res, result, 'AI insight generated');
  }

  return { status, insight };
}

module.exports = { createAiController };
