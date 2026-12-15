'use strict';

const mongoose = require('mongoose');

const savedRepoSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    owner: { type: String, required: true, maxlength: 39 },
    name: { type: String, required: true, maxlength: 100 },
    // Lower-cased "owner/name" so the same repository is never saved twice per user.
    fullNameKey: { type: String, required: true },
    description: { type: String, maxlength: 500, default: '' },
    language: { type: String, maxlength: 60, default: null },
    stars: { type: Number, default: 0 },
    note: { type: String, maxlength: 280, default: '' },
  },
  { timestamps: true },
);

savedRepoSchema.index({ user: 1, fullNameKey: 1 }, { unique: true });
savedRepoSchema.index({ user: 1, createdAt: -1 });

savedRepoSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    owner: this.owner,
    name: this.name,
    fullName: `${this.owner}/${this.name}`,
    description: this.description,
    language: this.language,
    stars: this.stars,
    note: this.note,
    savedAt: this.createdAt,
  };
};

module.exports = mongoose.models.SavedRepo || mongoose.model('SavedRepo', savedRepoSchema);
