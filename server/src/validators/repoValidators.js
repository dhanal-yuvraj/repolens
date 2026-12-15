'use strict';

const { badRequest } = require('../utils/errors');

// GitHub login rules: alphanumeric or single hyphens, max 39 chars.
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
// Repository names: letters, digits, '.', '-', '_' up to 100 chars.
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const ALLOWED_HOSTS = new Set(['github.com', 'www.github.com']);
// Top-level github.com paths that are not user/org namespaces.
const RESERVED_OWNERS = new Set([
  'about', 'apps', 'collections', 'enterprise', 'explore', 'features', 'login', 'logout',
  'marketplace', 'new', 'notifications', 'orgs', 'organizations', 'pricing', 'pulls',
  'issues', 'search', 'settings', 'sponsors', 'topics', 'trending', 'join', 'site', 'security',
]);
const MAX_URL_LENGTH = 300;

function isValidOwner(owner) {
  return typeof owner === 'string' && OWNER_RE.test(owner) && !RESERVED_OWNERS.has(owner.toLowerCase());
}

function isValidRepo(repo) {
  return typeof repo === 'string' && REPO_RE.test(repo) && repo !== '.' && repo !== '..' && !repo.endsWith('.git');
}

/**
 * Validate an owner/repo pair (route params, request bodies). Returns the
 * canonical pair or throws a 400. This is the only data ever forwarded to the
 * GitHub API — never a user-supplied URL.
 */
function validateOwnerRepo(owner, repo) {
  if (!isValidOwner(owner)) throw badRequest('Invalid GitHub owner name', 'INVALID_OWNER');
  if (!isValidRepo(repo)) throw badRequest('Invalid GitHub repository name', 'INVALID_REPO');
  return { owner, repo };
}

/**
 * Parse a user-supplied repository URL. Only github.com URLs are accepted; the
 * result is just { owner, repo }, which the GitHub service turns into a request
 * against its fixed, server-configured API origin.
 */
function parseRepoUrl(input) {
  if (typeof input !== 'string') throw badRequest('Repository URL must be a string', 'INVALID_URL');
  const trimmed = input.trim();
  if (!trimmed) throw badRequest('Repository URL is required', 'INVALID_URL');
  if (trimmed.length > MAX_URL_LENGTH) throw badRequest('Repository URL is too long', 'INVALID_URL');
  // Reject whitespace/control characters anywhere (URL parser would silently strip some).
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  if (/[\s\u0000-\u001f\u007f\\]/.test(trimmed)) throw badRequest('Repository URL contains invalid characters', 'INVALID_URL');

  const withProtocol = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url;
  try {
    url = new URL(withProtocol);
  } catch {
    throw badRequest('Repository URL is not a valid URL', 'INVALID_URL');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw badRequest('Only http(s) GitHub URLs are supported', 'INVALID_URL');
  }
  if (url.username || url.password) throw badRequest('URLs with credentials are not allowed', 'INVALID_URL');
  if (url.port) throw badRequest('URLs with a custom port are not allowed', 'INVALID_URL');
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
    throw badRequest('Only github.com repository URLs are supported', 'NOT_GITHUB_URL');
  }

  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw badRequest('URL must point to a repository, e.g. https://github.com/owner/repo', 'INVALID_REPO_PATH');
  }

  let [owner, repo] = segments;
  try {
    owner = decodeURIComponent(owner);
    repo = decodeURIComponent(repo);
  } catch {
    throw badRequest('Repository URL has invalid encoding', 'INVALID_URL');
  }
  if (repo.toLowerCase().endsWith('.git')) repo = repo.slice(0, -4);

  return validateOwnerRepo(owner, repo);
}

module.exports = { parseRepoUrl, validateOwnerRepo, isValidOwner, isValidRepo };
