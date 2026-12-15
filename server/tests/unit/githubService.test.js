'use strict';

const {
  normalizeRepo,
  normalizeLanguages,
  normalizeContributors,
  normalizeTree,
  buildActivity,
  decodeReadme,
  createGithubService,
} = require('../../src/services/githubService');
const { demoRepo, json } = require('../helpers/mockGithub');
const { testConfig } = require('../helpers/setup');

describe('githubService normalisation', () => {
  test('normalizeRepo keeps only safe, expected fields', () => {
    const r = normalizeRepo(demoRepo());
    expect(r).toMatchObject({ owner: 'octo', name: 'demo', stars: 1234, watchers: 78, license: { spdxId: 'MIT' } });
    expect(r.homepage).toBeNull(); // javascript: URL dropped
    expect(r.htmlUrl).toBe('https://github.com/octo/demo');
  });

  test('normalizeRepo rejects malformed payloads', () => {
    expect(() => normalizeRepo({})).toThrow(expect.objectContaining({ code: 'GITHUB_BAD_RESPONSE' }));
    expect(() => normalizeRepo(null)).toThrow();
  });

  test('normalizeLanguages computes percentages by bytes', () => {
    expect(normalizeLanguages({ CSS: 250, JavaScript: 750, Bad: 'x' })).toEqual([
      { name: 'JavaScript', bytes: 750, percent: 75 },
      { name: 'CSS', bytes: 250, percent: 25 },
    ]);
    expect(normalizeLanguages(null)).toEqual([]);
  });

  test('normalizeContributors drops non-GitHub avatar URLs', () => {
    const [a, b] = normalizeContributors([
      { login: 'alice', avatar_url: 'https://avatars.githubusercontent.com/u/1', contributions: 3, type: 'User' },
      { login: 'bob', avatar_url: 'https://evil.example/x.png', contributions: 1, type: 'User' },
    ]);
    expect(a.avatarUrl).toMatch(/^https:\/\/avatars\.githubusercontent\.com/);
    expect(a.htmlUrl).toBe('https://github.com/alice');
    expect(b.avatarUrl).toBeNull();
  });

  test('normalizeTree caps entries and reports truncation', () => {
    const tree = Array.from({ length: 250 }, (_, i) => ({ path: `f${i}.js`, type: 'blob', size: 1 }));
    tree.push({ path: 'lib', type: 'tree' }, { path: 'vendor/sub', type: 'commit' });
    const t = normalizeTree({ tree, truncated: true }, 100);
    expect(t.entries).toHaveLength(100);
    expect(t.totalEntries).toBe(252);
    expect(t.truncatedByGithub).toBe(true);
    expect(t.truncatedByRepoLens).toBe(true);
    expect(t.fileCount).toBe(250);
    expect(t.dirCount).toBe(1);
    expect(t.topExtensions[0]).toEqual({ ext: 'js', count: 250 });
  });

  test('buildActivity counts commits per week and month from real dates', () => {
    const now = Date.UTC(2026, 11, 15);
    const commits = [
      { date: new Date(now - 1 * 86400000).toISOString(), authorLogin: 'a' },
      { date: new Date(now - 2 * 86400000).toISOString(), authorLogin: 'b' },
      { date: new Date(now - 20 * 86400000).toISOString(), authorLogin: 'a' },
      { date: null },
    ];
    const a = buildActivity(commits, now);
    expect(a.weeks).toHaveLength(12);
    expect(a.weeks[11].commits).toBe(2);
    expect(a.commitsInWindow).toBe(3);
    expect(a.uniqueAuthorsInSample).toBe(2);
    expect(a.months).toHaveLength(12);
    expect(a.months[11]).toEqual({ month: '2026-12', commits: 2 });
    expect(a.months[10]).toEqual({ month: '2026-11', commits: 1 });
  });

  test('decodeReadme decodes base64 and truncates large files', () => {
    const content = Buffer.from('x'.repeat(5000)).toString('base64');
    const r = decodeReadme({ content, encoding: 'base64', path: 'README.md', size: 5000 }, 1000);
    expect(r.content).toHaveLength(1000);
    expect(r.truncated).toBe(true);
    expect(decodeReadme({ content: 'abc', encoding: 'none' }, 1000)).toBeNull();
  });
});

describe('githubService.fetchFullAnalysis', () => {
  const config = testConfig();

  function serviceWith(routes) {
    const client = {
      get: jest.fn(async (path) => {
        const handler = routes[path];
        if (!handler) throw Object.assign(new Error('nf'), { code: 'REPO_NOT_FOUND', status: 404, expose: true });
        return handler();
      }),
    };
    return { service: createGithubService({ client, config }), client };
  }

  test('rejects private repositories', async () => {
    const { service } = serviceWith({ '/repos/o/r': () => ({ status: 200, data: demoRepo('o', 'r', { private: true }) }) });
    await expect(service.fetchFullAnalysis('o', 'r')).rejects.toMatchObject({ code: 'PRIVATE_REPO_UNSUPPORTED' });
  });

  test('handles empty repositories (204 contributors, 409 commits/tree, no README)', async () => {
    const { service } = serviceWith({
      '/repos/o/r': () => ({ status: 200, data: demoRepo('o', 'r') }),
      '/repos/o/r/languages': () => ({ status: 200, data: {} }),
      '/repos/o/r/contributors': () => ({ status: 204, data: null }),
      '/repos/o/r/commits': () => ({ status: 409, data: {} }),
      '/repos/o/r/git/trees/main': () => ({ status: 409, data: {} }),
      '/repos/o/r/readme': () => ({ status: 404, data: {} }),
    });
    const a = await service.fetchFullAnalysis('o', 'r');
    expect(a.languages).toEqual([]);
    expect(a.contributors).toEqual([]);
    expect(a.commits).toEqual([]);
    expect(a.tree).toBeNull();
    expect(a.readme).toBeNull();
    expect(a.warnings).toEqual([]);
  });

  test('degrades individual sections and records warnings', async () => {
    const { service } = serviceWith({
      '/repos/o/r': () => ({ status: 200, data: demoRepo('o', 'r') }),
      '/repos/o/r/languages': () => ({ status: 200, data: { Go: 10 } }),
      '/repos/o/r/contributors': () => ({ status: 403, data: {} }),
    });
    const a = await service.fetchFullAnalysis('o', 'r');
    expect(a.languages).toHaveLength(1);
    expect(a.contributors).toEqual([]);
    expect(a.contributorsNote).toMatch(/very large/);
    expect(a.warnings.map((w) => w.section).sort()).toEqual(['commits', 'readme', 'tree']);
  });

  test('json helper sanity', () => {
    expect(json({}).status).toBe(200);
  });
});
