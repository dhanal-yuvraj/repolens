'use strict';

const CacheEntry = require('../models/CacheEntry');

/**
 * MongoDB-backed cache shared by all API instances.
 * `get` returns { data, fetchedAt, expiresAt, fresh } or null.
 */
function createCacheService({ config, logger }) {
  async function get(key) {
    const doc = await CacheEntry.findOne({ key }).lean();
    if (!doc) return null;
    return {
      data: doc.data,
      fetchedAt: doc.fetchedAt,
      expiresAt: doc.expiresAt,
      fresh: doc.expiresAt.getTime() > Date.now(),
    };
  }

  async function set(key, kind, data, ttlSec = config.cache.ttlSec) {
    const now = Date.now();
    const fetchedAt = new Date(now);
    const expiresAt = new Date(now + ttlSec * 1000);
    const purgeAt = new Date(now + (ttlSec + config.cache.staleRetentionSec) * 1000);
    try {
      await CacheEntry.updateOne(
        { key },
        { $set: { kind, data, fetchedAt, expiresAt, purgeAt } },
        { upsert: true },
      );
    } catch (err) {
      // A cache write failure must not fail the user's request.
      logger.warn('Cache write failed', { key, error: err.message });
    }
    return { fetchedAt, expiresAt };
  }

  async function remove(key) {
    await CacheEntry.deleteOne({ key });
  }

  return { get, set, remove };
}

module.exports = { createCacheService };
