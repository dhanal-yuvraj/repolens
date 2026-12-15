'use strict';

const { AppError } = require('../utils/errors');

/**
 * CSRF defence in depth (with SameSite=Strict cookies): state-changing requests
 * must be JSON. Browsers cannot send a cross-site application/json request
 * without a CORS preflight, which the strict CORS allowlist rejects.
 */
function requireJsonForMutations(req, res, next) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const hasBody = Number(req.get('content-length') || 0) > 0 || req.get('transfer-encoding');
    if ((hasBody || req.method !== 'DELETE') && !req.is('application/json')) {
      return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Requests must use Content-Type: application/json'));
    }
  }
  return next();
}

module.exports = { requireJsonForMutations };
