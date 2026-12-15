'use strict';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { conflict, unauthorized } = require('../utils/errors');

const COOKIE_NAME = 'rl_token';

function createAuthService({ config }) {
  const rounds = config.isTest ? 4 : 12;
  // Used to keep login timing similar whether or not the email exists.
  const dummyHash = bcrypt.hashSync('not-a-real-password-0', rounds);

  function signToken(user) {
    return jwt.sign({ sub: user._id.toString(), ver: user.tokenVersion }, config.jwt.secret, {
      algorithm: 'HS256',
      expiresIn: config.jwt.expiresInSec,
    });
  }

  async function register({ email, username, password }) {
    const existing = await User.exists({ email });
    if (existing) throw conflict('An account with this email already exists', 'EMAIL_TAKEN');
    const passwordHash = await bcrypt.hash(password, rounds);
    try {
      const user = await User.create({ email, username, passwordHash });
      return { user, token: signToken(user) };
    } catch (err) {
      if (err.code === 11000) throw conflict('An account with this email already exists', 'EMAIL_TAKEN');
      throw err;
    }
  }

  async function login({ email, password }) {
    const user = await User.findOne({ email }).select('+passwordHash');
    const ok = await bcrypt.compare(password, user ? user.passwordHash : dummyHash);
    if (!user || !ok) throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    return { user, token: signToken(user) };
  }

  /** Verify a token and load its user. Throws 401 with a specific code. */
  async function verify(token) {
    let payload;
    try {
      payload = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] });
    } catch (err) {
      if (err.name === 'TokenExpiredError') throw unauthorized('Your session has expired. Please log in again.', 'TOKEN_EXPIRED');
      throw unauthorized('Invalid authentication token', 'TOKEN_INVALID');
    }
    if (typeof payload.sub !== 'string' || !/^[a-f0-9]{24}$/.test(payload.sub)) {
      throw unauthorized('Invalid authentication token', 'TOKEN_INVALID');
    }
    const user = await User.findById(payload.sub);
    if (!user || user.tokenVersion !== payload.ver) {
      throw unauthorized('Your session is no longer valid. Please log in again.', 'TOKEN_REVOKED');
    }
    return user;
  }

  /** Invalidate every token issued for the user (logout everywhere). */
  async function revokeAll(userId) {
    await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
  }

  function cookieOptions() {
    return {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: 'strict',
      path: '/api',
      maxAge: config.jwt.expiresInSec * 1000,
    };
  }

  return { register, login, verify, revokeAll, cookieOptions, COOKIE_NAME };
}

module.exports = { createAuthService, COOKIE_NAME };
