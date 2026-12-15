'use strict';

const { serializeError } = require('../utils/logger');

function notFoundHandler(req, res) {
  res.status(404).json({ success: false, message: 'Endpoint not found', code: 'NOT_FOUND' });
}

/**
 * Central error handler. Only operational AppErrors expose their message;
 * everything else becomes a generic 500. Stack traces are logged, never sent.
 */
function errorHandler({ logger }) {
  // Express identifies error handlers by arity, so all four params are required.
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Something went wrong. Please try again later.';
    let details;

    if (err && err.expose && err.code && err.status) {
      ({ status, code, message, details } = err);
      if (err.retryAfterSec) res.set('Retry-After', String(err.retryAfterSec));
    } else if (err && err.type === 'entity.too.large') {
      status = 413;
      code = 'PAYLOAD_TOO_LARGE';
      message = 'Request body is too large';
    } else if (err && err.type === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_JSON';
      message = 'Request body is not valid JSON';
    } else if (err && err.message === 'CORS_NOT_ALLOWED') {
      status = 403;
      code = 'CORS_NOT_ALLOWED';
      message = 'Origin not allowed';
    } else if (err && (err.name === 'MongoServerSelectionError' || err.name === 'MongoNetworkError' || err.name === 'MongooseServerSelectionError' || /buffering timed out|Client must be connected|connection .* closed/i.test(err.message || ''))) {
      status = 503;
      code = 'DATABASE_UNAVAILABLE';
      message = 'The database is temporarily unavailable. Please try again shortly.';
    }

    if (status >= 500) {
      logger.error('Request failed', { requestId: req.id, code, error: serializeError(err) });
    }

    const body = { success: false, message, code };
    if (details && status < 500) body.details = details;
    if (err && err.retryAfterSec) body.retryAfterSec = err.retryAfterSec;
    body.requestId = req.id;
    res.status(status).json(body);
  };
}

module.exports = { errorHandler, notFoundHandler };
