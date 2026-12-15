'use strict';

const mongoose = require('mongoose');

/**
 * One document per (user, repository). Re-analysing updates `lastAnalyzedAt`
 * and increments `count` rather than creating duplicates.
 */
const historySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    owner: { type: String, required: true, maxlength: 39 },
    name: { type: String, required: true, maxlength: 100 },
    fullNameKey: { type: String, required: true },
    description: { type: String, maxlength: 500, default: '' },
    language: { type: String, maxlength: 60, default: null },
    stars: { type: Number, default: 0 },
    count: { type: Number, default: 1 },
    lastAnalyzedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

historySchema.index({ user: 1, fullNameKey: 1 }, { unique: true });
historySchema.index({ user: 1, lastAnalyzedAt: -1 });

historySchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    owner: this.owner,
    name: this.name,
    fullName: `${this.owner}/${this.name}`,
    description: this.description,
    language: this.language,
    stars: this.stars,
    count: this.count,
    firstAnalyzedAt: this.createdAt,
    lastAnalyzedAt: this.lastAnalyzedAt,
  };
};

module.exports = mongoose.models.AnalysisHistory || mongoose.model('AnalysisHistory', historySchema);
