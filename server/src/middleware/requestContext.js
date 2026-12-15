'use strict';

const crypto = require('node:crypto');

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Assign a request ID (reusing a well-formed incoming one) and log the request on completion. */
function requestContext({ logger, config }) {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    req.id = incoming && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
    res.set('X-Request-Id', req.id);
    if (config.exposeInstanceId) res.set('X-Instance-Id', config.instanceId);

    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const fields = {
        requestId: req.id,
        method: req.method,
        // Path only: query strings may contain user input.
        path: req.originalUrl.split('?')[0].slice(0, 200),
        status: res.statusCode,
        durationMs: Math.round(ms * 10) / 10,
        ip: req.ip,
        userId: req.user ? req.user.id : undefined,
      };
      if (res.statusCode >= 500) logger.error('request', fields);
      else logger.info('request', fields);
    });
    next();
  };
}

module.exports = { requestContext };
