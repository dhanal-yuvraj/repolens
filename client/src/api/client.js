/**
 * Thin fetch wrapper for the RepoLens API. All requests are same-origin
 * (/api via the Vite proxy in dev, NGINX in Docker) and carry the httpOnly auth cookie.
 */
export class ApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', retryAfterSec = null, details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
    this.details = details;
  }
}

const DEFAULT_TIMEOUT_MS = 60000;

async function request(method, path, { body, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : signal || timeout;
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: combined,
    });
  } catch (err) {
    if (err.name === 'AbortError' && signal?.aborted) throw err;
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new ApiError('The request timed out. Please try again.', { code: 'CLIENT_TIMEOUT' });
    }
    throw new ApiError('Could not reach the RepoLens server. Check your connection.', { code: 'NETWORK_ERROR' });
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.success === false) {
    const retryHeader = Number.parseInt(response.headers.get('Retry-After') || '', 10);
    throw new ApiError(payload?.message || `Request failed (${response.status})`, {
      status: response.status,
      code: payload?.code || 'HTTP_ERROR',
      retryAfterSec: payload?.retryAfterSec ?? (Number.isFinite(retryHeader) ? retryHeader : null),
      details: payload?.details || null,
    });
  }
  return payload;
}

export const api = {
  // Repositories
  analyzeUrl: (url, opts) => request('POST', '/repos/analyze', { body: { url }, ...opts }),
  analyzeRepo: (owner, repo, { refresh = false, ...opts } = {}) =>
    request('GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${refresh ? '?refresh=true' : ''}`, opts),
  parseUrl: (url) => request('POST', '/repos/parse', { body: { url } }),

  // AI
  aiStatus: () => request('GET', '/ai/status'),
  aiInsight: (owner, repo, action) =>
    request('POST', `/ai/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, { body: { action }, timeoutMs: 90000 }),

  // Auth
  me: () => request('GET', '/auth/me'),
  login: (email, password) => request('POST', '/auth/login', { body: { email, password } }),
  register: (data) => request('POST', '/auth/register', { body: data }),
  logout: () => request('POST', '/auth/logout', { body: {} }),

  // Saved repositories
  listSaved: (page = 1, limit = 10) => request('GET', `/saved?page=${page}&limit=${limit}`),
  checkSaved: (owner, repo) => request('GET', `/saved/check/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`),
  saveRepo: (owner, repo) => request('POST', '/saved', { body: { owner, repo } }),
  removeSaved: (id) => request('DELETE', `/saved/${encodeURIComponent(id)}`),

  // History
  listHistory: (page = 1, limit = 10) => request('GET', `/history?page=${page}&limit=${limit}`),
  removeHistory: (id) => request('DELETE', `/history/${encodeURIComponent(id)}`),
  clearHistory: () => request('DELETE', '/history'),
};

/** Human-friendly explanation for common error codes. */
export function describeError(err) {
  if (!(err instanceof ApiError)) return { title: 'Something went wrong', message: 'An unexpected error occurred.' };
  const wait = err.retryAfterSec ? ` Try again in ${formatWait(err.retryAfterSec)}.` : '';
  switch (err.code) {
    case 'RATE_LIMITED':
      return { title: 'Slow down a little', message: `${err.message}${wait}`, kind: 'rate-limit' };
    case 'GITHUB_RATE_LIMITED':
      return { title: 'GitHub API limit reached', message: `RepoLens has used up its GitHub API quota for now.${wait}`, kind: 'rate-limit' };
    case 'REPO_NOT_FOUND':
      return { title: 'Repository not found', message: 'It may be private, renamed, or deleted. Check the URL and try again.' };
    case 'PRIVATE_REPO_UNSUPPORTED':
      return { title: 'Private repository', message: 'RepoLens only analyzes public repositories.' };
    case 'AI_NOT_CONFIGURED':
      return { title: 'AI is not configured', message: 'The server has no Gemini API key. All other analysis features still work.', kind: 'config' };
    case 'AI_QUOTA_EXCEEDED':
      return { title: 'AI quota reached', message: `The Gemini quota has been used up.${wait}`, kind: 'rate-limit' };
    case 'NETWORK_ERROR':
    case 'CLIENT_TIMEOUT':
      return { title: 'Connection problem', message: err.message };
    default:
      return { title: err.status >= 500 ? 'Service problem' : 'Request failed', message: err.message };
  }
}

export function formatWait(sec) {
  if (sec < 60) return `${sec} second${sec === 1 ? '' : 's'}`;
  const min = Math.ceil(sec / 60);
  return `${min} minute${min === 1 ? '' : 's'}`;
}
