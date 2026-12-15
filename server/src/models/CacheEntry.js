'use strict';

const mongoose = require('mongoose');

/**
 * Shared persistent cache (used by every API instance).
 * - `expiresAt`: after this the entry is stale and a refresh is attempted.
 * - `purgeAt`:   MongoDB TTL index deletes the document after this, which bounds
 *                how long stale data can be served when GitHub is failing.
 */
const cacheSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    kind: { type: String, required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    fetchedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    purgeAt: { type: Date, required: true },
  },
  { minimize: false },
);

cacheSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.CacheEntry || mongoose.model('CacheEntry', cacheSchema);
