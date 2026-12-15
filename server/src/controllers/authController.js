'use strict';

const { validateRegister, validateLogin } = require('../validators/authValidators');
const { sendSuccess } = require('../utils/respond');
const SavedRepo = require('../models/SavedRepo');
const AnalysisHistory = require('../models/AnalysisHistory');
const { AppError } = require('../utils/errors');

/**
 * `loginLimiter` counts FAILED logins per account (email), so credential stuffing
 * spread across many IPs still hits a per-account ceiling.
 */
function createAuthController({ authService, loginLimiter }) {
  const setCookie = (res, token) => res.cookie(authService.COOKIE_NAME, token, authService.cookieOptions());

  async function register(req, res) {
    const input = validateRegister(req.body);
    const { user, token } = await authService.register(input);
    setCookie(res, token);
    sendSuccess(res, { user: user.toPublic() }, 'Account created', 201);
  }

  async function login(req, res) {
    const input = validateLogin(req.body);
    const key = `email:${input.email}`;
    const state = await loginLimiter.get(key).catch(() => null);
    if (state && state.consumedPoints >= loginLimiter.points) {
      const retryAfterSec = Math.max(1, Math.ceil(state.msBeforeNext / 1000));
      throw new AppError(429, 'RATE_LIMITED', 'Too many failed login attempts for this account. Please try again later.', {
        retryAfterSec,
        details: { limiter: 'loginAccount' },
      });
    }
    let result;
    try {
      result = await authService.login(input);
    } catch (err) {
      if (err.code === 'INVALID_CREDENTIALS') await loginLimiter.penalty(key, 1).catch(() => {});
      throw err;
    }
    await loginLimiter.delete(key).catch(() => {});
    const { user, token } = result;
    setCookie(res, token);
    sendSuccess(res, { user: user.toPublic() }, 'Logged in');
  }

  async function logout(req, res) {
    // Revoke server-side too, so a copied token cannot be reused after logout.
    if (req.user) await authService.revokeAll(req.user.id);
    res.clearCookie(authService.COOKIE_NAME, { ...authService.cookieOptions(), maxAge: undefined });
    sendSuccess(res, null, 'Logged out');
  }

  async function me(req, res) {
    const [savedCount, historyCount] = await Promise.all([
      SavedRepo.countDocuments({ user: req.user.id }),
      AnalysisHistory.countDocuments({ user: req.user.id }),
    ]);
    sendSuccess(res, { user: req.user.doc.toPublic(), stats: { savedCount, historyCount } });
  }

  return { register, login, logout, me };
}

module.exports = { createAuthController };
