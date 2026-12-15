'use strict';

const { unauthorized } = require('../utils/errors');

const TOKEN_ERRORS = new Set(['TOKEN_INVALID', 'TOKEN_EXPIRED', 'TOKEN_REVOKED']);

/**
 * Resolve the user from the auth cookie if present. Never fails the request:
 * an invalid token simply means "anonymous", and the reason is kept so
 * `requireAuth` can return a precise error code.
 */
function optionalAuth({ authService }) {
  return async (req, res, next) => {
    const token = req.cookies?.[authService.COOKIE_NAME];
    if (!token || typeof token !== 'string') return next();
    try {
      const user = await authService.verify(token);
      req.user = { id: user._id.toString(), doc: user };
    } catch (err) {
      // Only a genuinely bad token logs the user out. Infrastructure errors (e.g. the
      // database is briefly unavailable) must not wipe a valid session cookie.
      if (!TOKEN_ERRORS.has(err.code)) return next(err);
      req.authError = err;
      res.clearCookie(authService.COOKIE_NAME, { ...authService.cookieOptions(), maxAge: undefined });
    }
    return next();
  };
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  return next(req.authError || unauthorized());
}

module.exports = { optionalAuth, requireAuth };
