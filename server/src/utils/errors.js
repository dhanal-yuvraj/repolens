'use strict';

/**
 * Operational error with a stable machine-readable `code`. Only AppErrors have
 * their message shown to clients; anything else becomes a generic 500.
 */
class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = extra.retryAfterSec;
    this.details = extra.details;
    this.expose = true;
  }
}

const badRequest = (message, code = 'VALIDATION_ERROR', details) =>
  new AppError(400, code, message, { details });
const unauthorized = (message = 'Authentication required', code = 'UNAUTHORIZED') =>
  new AppError(401, code, message);
const notFound = (message = 'Resource not found', code = 'NOT_FOUND') => new AppError(404, code, message);
const conflict = (message, code = 'CONFLICT') => new AppError(409, code, message);

module.exports = { AppError, badRequest, unauthorized, notFound, conflict };
