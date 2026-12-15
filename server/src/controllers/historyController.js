'use strict';

const AnalysisHistory = require('../models/AnalysisHistory');
const { sendSuccess } = require('../utils/respond');
const { parsePagination, pageMeta } = require('../utils/pagination');
const { notFound } = require('../utils/errors');
const { assertObjectId } = require('./savedController');

async function list(req, res) {
  const p = parsePagination(req.query);
  const filter = { user: req.user.id };
  const [items, total] = await Promise.all([
    AnalysisHistory.find(filter).sort({ lastAnalyzedAt: -1 }).skip(p.skip).limit(p.limit),
    AnalysisHistory.countDocuments(filter),
  ]);
  sendSuccess(res, { items: items.map((i) => i.toPublic()), pagination: pageMeta(p, total) });
}

async function remove(req, res) {
  assertObjectId(req.params.id);
  const deleted = await AnalysisHistory.findOneAndDelete({ _id: req.params.id, user: req.user.id });
  if (!deleted) throw notFound('History entry not found');
  sendSuccess(res, { id: req.params.id }, 'History entry removed');
}

async function clear(req, res) {
  const result = await AnalysisHistory.deleteMany({ user: req.user.id });
  sendSuccess(res, { deleted: result.deletedCount }, 'History cleared');
}

module.exports = { list, remove, clear };
