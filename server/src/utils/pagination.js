'use strict';

const { badRequest } = require('./errors');

/** Parse ?page & ?limit safely (only plain digit strings accepted). */
function parsePagination(query, { defaultLimit = 10, maxLimit = 50 } = {}) {
  const read = (value, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^\d{1,6}$/.test(value)) {
      throw badRequest('page and limit must be positive integers');
    }
    return Number.parseInt(value, 10);
  };
  const page = Math.max(1, read(query.page, 1));
  const limit = Math.min(maxLimit, Math.max(1, read(query.limit, defaultLimit)));
  return { page, limit, skip: (page - 1) * limit };
}

function pageMeta({ page, limit }, total) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

module.exports = { parsePagination, pageMeta };
