'use strict';

const { badRequest } = require('../utils/errors');

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;
const USERNAME_RE = /^[A-Za-z0-9_-]{3,30}$/;

function requireString(value, field) {
  if (typeof value !== 'string') throw badRequest(`${field} is required`, 'VALIDATION_ERROR', { field });
  return value;
}

function validateRegister(body = {}) {
  const email = requireString(body.email, 'email').trim().toLowerCase();
  const username = requireString(body.username, 'username').trim();
  const password = requireString(body.password, 'password');

  if (!EMAIL_RE.test(email) || email.length > 254) throw badRequest('Enter a valid email address', 'VALIDATION_ERROR', { field: 'email' });
  if (!USERNAME_RE.test(username)) {
    throw badRequest('Username must be 3-30 characters: letters, numbers, - or _', 'VALIDATION_ERROR', { field: 'username' });
  }
  if (password.length < 8 || password.length > 72) {
    // bcrypt only uses the first 72 bytes, so longer passwords are rejected rather than silently truncated.
    throw badRequest('Password must be between 8 and 72 characters', 'VALIDATION_ERROR', { field: 'password' });
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw badRequest('Password is too long', 'VALIDATION_ERROR', { field: 'password' });
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw badRequest('Password must contain at least one letter and one number', 'VALIDATION_ERROR', { field: 'password' });
  }
  return { email, username, password };
}

function validateLogin(body = {}) {
  const email = requireString(body.email, 'email').trim().toLowerCase();
  const password = requireString(body.password, 'password');
  if (!email || email.length > 254 || !password || password.length > 200) {
    throw badRequest('Email and password are required');
  }
  return { email, password };
}

module.exports = { validateRegister, validateLogin };
