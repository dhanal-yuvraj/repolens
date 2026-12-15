import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import App from '../App.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';

export function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

/**
 * Mock window.fetch with a route table: { 'GET /api/auth/me': () => Response }.
 * Unmatched requests fail loudly so tests notice unexpected calls.
 */
export function mockFetch(routes) {
  const calls = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    const path = String(url);
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined });
    const key = Object.keys(routes).find((k) => {
      const [m, p] = k.split(' ');
      return m === method && (p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : path === p);
    });
    if (!key) return jsonResponse({ success: false, message: `Unmocked ${method} ${path}`, code: 'UNMOCKED' }, 500);
    return routes[key]({ path, init });
  });
  return { spy, calls };
}

export const anonymous = { 'GET /api/auth/me': () => jsonResponse({ success: false, code: 'UNAUTHORIZED', message: 'Authentication required' }, 401) };

export const signedIn = (user = { id: 'u1', email: 'a@example.com', username: 'alice', createdAt: '2026-01-01T00:00:00Z' }) => ({
  'GET /api/auth/me': () => jsonResponse({ success: true, data: { user, stats: { savedCount: 1, historyCount: 2 } } }),
});

export function renderApp(route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

export const sampleAnalysis = {
  repository: {
    owner: 'octo', name: 'demo', fullName: 'octo/demo', description: 'A demo repository', htmlUrl: 'https://github.com/octo/demo',
    homepage: null, ownerAvatarUrl: 'https://avatars.githubusercontent.com/u/1', stars: 12345, forks: 56, watchers: 78, openIssues: 9,
    language: 'JavaScript', defaultBranch: 'main', createdAt: '2020-01-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    pushedAt: '2026-12-01T00:00:00Z', license: { name: 'MIT License', spdxId: 'MIT' }, topics: ['demo'], archived: false,
    isFork: false, isTemplate: false, visibility: 'public',
  },
  languages: [{ name: 'JavaScript', bytes: 7500, percent: 75 }, { name: 'CSS', bytes: 2500, percent: 25 }],
  contributors: [{ login: 'alice', avatarUrl: null, htmlUrl: 'https://github.com/alice', contributions: 50 }],
  contributorsNote: null,
  commits: [{ sha: 'a'.repeat(40), shortSha: 'aaaaaaa', title: 'Initial commit', message: 'Initial commit', authorLogin: 'alice', date: '2026-12-01T00:00:00Z', htmlUrl: 'https://github.com/octo/demo/commit/aaa' }],
  activity: {
    sampleSize: 1, sampleLimit: 100, commitsInWindow: 1, uniqueAuthorsInSample: 1, newestCommitAt: '2026-12-01T00:00:00Z', oldestCommitInSampleAt: '2026-12-01T00:00:00Z',
    weeks: Array.from({ length: 12 }, (_, i) => ({ weekStart: new Date(Date.UTC(2026, 8, 1 + i * 7)).toISOString(), commits: i === 11 ? 1 : 0 })),
    months: Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, commits: i === 11 ? 1 : 0 })),
  },
  tree: {
    entries: [{ path: 'src', type: 'dir', size: null }, { path: 'src/index.js', type: 'file', size: 120 }, { path: 'README.md', type: 'file', size: 40 }],
    totalEntries: 3, fileCount: 2, dirCount: 1, truncatedByGithub: false, truncatedByRepoLens: false, topExtensions: [{ ext: 'js', count: 1 }],
  },
  readme: { path: 'README.md', content: '# Demo Project\n\nHello **world**.\n\n<script>window.__pwned = true</script>\n\n<img src="x" onerror="window.__pwned=true">\n\n[bad](javascript:alert(1)) [docs](docs/guide.md)', size: 100, truncated: false },
  warnings: [],
  meta: { cached: false, stale: false, fetchedAt: '2026-12-15T00:00:00Z', githubRateLimit: { limit: 60, remaining: 50, resetAt: '2026-12-15T01:00:00Z' } },
};
