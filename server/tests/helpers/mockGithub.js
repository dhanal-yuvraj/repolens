'use strict';

/**
 * In-memory fake of the GitHub REST API for tests. Routes are matched on the
 * URL pathname; every call is recorded so tests can assert on upstream usage.
 */
const SHA = (n) => String(n).padStart(40, 'a').slice(0, 40);

function json(body, status = 200, headers = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'x-ratelimit-limit': '60',
      'x-ratelimit-remaining': '55',
      'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600),
      'x-ratelimit-resource': 'core',
      ...headers,
    },
  });
}

function demoRepo(owner = 'octo', name = 'demo', extra = {}) {
  return {
    full_name: `${owner}/${name}`,
    name,
    owner: { login: owner, avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4', type: 'Organization' },
    description: 'A demo repository',
    homepage: 'javascript:alert(1)',
    stargazers_count: 1234,
    forks_count: 56,
    subscribers_count: 78,
    watchers_count: 1234,
    open_issues_count: 9,
    language: 'JavaScript',
    default_branch: 'main',
    created_at: '2020-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    pushed_at: '2026-12-01T00:00:00Z',
    size: 2048,
    license: { name: 'MIT License', spdx_id: 'MIT' },
    topics: ['demo', 'testing'],
    archived: false,
    fork: false,
    private: false,
    visibility: 'public',
    ...extra,
  };
}

function defaultRoutes({ readme = '# Demo\n\nHello **world**.' } = {}) {
  const now = Date.now();
  return {
    '/repos/octo/demo': () => json(demoRepo()),
    '/repos/octo/demo/languages': () => json({ JavaScript: 7500, CSS: 2000, HTML: 500 }),
    '/repos/octo/demo/contributors': () =>
      json([
        { login: 'alice', avatar_url: 'https://avatars.githubusercontent.com/u/2', contributions: 50, type: 'User' },
        { login: 'bob', avatar_url: 'https://evil.example.com/x.png', contributions: 10, type: 'User' },
      ]),
    '/repos/octo/demo/commits': () =>
      json(
        Array.from({ length: 3 }, (_, i) => ({
          sha: SHA(i + 1),
          commit: { message: `Commit ${i + 1}\n\nBody`, author: { name: 'Alice', date: new Date(now - i * 86400000).toISOString() } },
          author: { login: 'alice', avatar_url: 'https://avatars.githubusercontent.com/u/2' },
        })),
      ),
    [`/repos/octo/demo/git/trees/${SHA(1)}`]: () =>
      json({
        truncated: false,
        tree: [
          { path: 'src', type: 'tree' },
          { path: 'src/index.js', type: 'blob', size: 100 },
          { path: 'README.md', type: 'blob', size: 50 },
          { path: 'package.json', type: 'blob', size: 20 },
        ],
      }),
    '/repos/octo/demo/readme': () =>
      json({ path: 'README.md', encoding: 'base64', size: readme.length, content: Buffer.from(readme).toString('base64') }),
  };
}

function createMockGithub(routes = defaultRoutes()) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, search: u.search, headers: init.headers });
    // GitHub paths are case-insensitive for owner/repo.
    const handler = routes[u.pathname] || routes[Object.keys(routes).find((k) => k.toLowerCase() === u.pathname.toLowerCase())];
    if (!handler) return json({ message: 'Not Found' }, 404);
    return handler(u, init);
  };
  return { fetchImpl, calls, routes };
}

module.exports = { createMockGithub, defaultRoutes, demoRepo, json, SHA };
