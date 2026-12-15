'use strict';

// Express 5 already forwards rejected promises to the error handler; this
// wrapper is kept explicit so controllers read the same in either version.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { asyncHandler };
