'use strict';

const AnalysisHistory = require('../models/AnalysisHistory');

/** Upsert one history row per (user, repository) — no duplicates. */
async function record(userId, repository, attempt = 0) {
  const fullNameKey = repository.fullName.toLowerCase();
  try {
    await upsert(userId, repository, fullNameKey);
  } catch (err) {
    // Two concurrent first-time upserts can race on the unique index; the retry updates.
    if (err.code === 11000 && attempt === 0) return record(userId, repository, 1);
    throw err;
  }
  return undefined;
}

async function upsert(userId, repository, fullNameKey) {
  await AnalysisHistory.updateOne(
    { user: userId, fullNameKey },
    {
      $set: {
        owner: repository.owner,
        name: repository.name,
        description: (repository.description || '').slice(0, 500),
        language: repository.language,
        stars: repository.stars,
        lastAnalyzedAt: new Date(),
      },
      $inc: { count: 1 },
      $setOnInsert: { user: userId, fullNameKey },
    },
    { upsert: true },
  );
}

module.exports = { record };
