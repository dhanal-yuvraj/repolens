'use strict';

const mongoose = require('mongoose');
const SavedRepo = require('../models/SavedRepo');
const { validateOwnerRepo } = require('../validators/repoValidators');
const { sendSuccess } = require('../utils/respond');
const { parsePagination, pageMeta } = require('../utils/pagination');
const { badRequest, notFound, conflict } = require('../utils/errors');

function assertObjectId(id) {
  if (typeof id !== 'string' || !mongoose.isValidObjectId(id) || !/^[a-f0-9]{24}$/i.test(id)) {
    throw badRequest('Invalid id', 'INVALID_ID');
  }
}

function createSavedController({ analysisService }) {
  async function list(req, res) {
    const p = parsePagination(req.query);
    const filter = { user: req.user.id };
    const [items, total] = await Promise.all([
      SavedRepo.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit),
      SavedRepo.countDocuments(filter),
    ]);
    sendSuccess(res, { items: items.map((i) => i.toPublic()), pagination: pageMeta(p, total) });
  }

  async function create(req, res) {
    const { owner, repo } = validateOwnerRepo(req.body?.owner, req.body?.repo);
    const note = req.body?.note;
    if (note !== undefined && (typeof note !== 'string' || note.length > 280)) {
      throw badRequest('Note must be a string of at most 280 characters');
    }
    const fullNameKey = `${owner}/${repo}`.toLowerCase();
    if (await SavedRepo.exists({ user: req.user.id, fullNameKey })) {
      throw conflict('Repository is already saved', 'ALREADY_SAVED');
    }
    // Confirm the repository exists (and use GitHub's canonical casing). Uses the shared
    // analysis cache, so saving a repository that was just analysed costs no GitHub calls.
    const meta = (await analysisService.analyze(owner, repo)).repository;
    try {
      const saved = await SavedRepo.create({
        user: req.user.id,
        owner: meta.owner,
        name: meta.name,
        fullNameKey: meta.fullName.toLowerCase(),
        description: (meta.description || '').slice(0, 500),
        language: meta.language,
        stars: meta.stars,
        note: note || '',
      });
      sendSuccess(res, saved.toPublic(), 'Repository saved', 201);
    } catch (err) {
      if (err.code === 11000) throw conflict('Repository is already saved', 'ALREADY_SAVED');
      throw err;
    }
  }

  async function remove(req, res) {
    assertObjectId(req.params.id);
    // Ownership is part of the query: a user can never delete another user's item.
    const deleted = await SavedRepo.findOneAndDelete({ _id: req.params.id, user: req.user.id });
    if (!deleted) throw notFound('Saved repository not found');
    sendSuccess(res, { id: req.params.id }, 'Repository removed');
  }

  /** GET /api/saved/check/:owner/:repo -> { saved, id } */
  async function check(req, res) {
    const { owner, repo } = validateOwnerRepo(req.params.owner, req.params.repo);
    const doc = await SavedRepo.findOne({ user: req.user.id, fullNameKey: `${owner}/${repo}`.toLowerCase() });
    sendSuccess(res, { saved: Boolean(doc), id: doc ? doc._id.toString() : null });
  }

  return { list, create, remove, check };
}

module.exports = { createSavedController, assertObjectId };
