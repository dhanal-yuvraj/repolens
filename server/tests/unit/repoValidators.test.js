'use strict';

const { parseRepoUrl, validateOwnerRepo } = require('../../src/validators/repoValidators');

describe('parseRepoUrl', () => {
  test.each([
    ['https://github.com/facebook/react', 'facebook', 'react'],
    ['http://github.com/facebook/react', 'facebook', 'react'],
    ['github.com/facebook/react', 'facebook', 'react'],
    ['https://www.github.com/facebook/react/', 'facebook', 'react'],
    ['https://github.com/facebook/react.git', 'facebook', 'react'],
    ['https://github.com/facebook/react/tree/main/packages', 'facebook', 'react'],
    ['https://github.com/socketio/socket.io', 'socketio', 'socket.io'],
    ['https://github.com/a-b/c_d-e.f', 'a-b', 'c_d-e.f'],
    ['  https://github.com/vercel/next.js  ', 'vercel', 'next.js'],
    ['https://github.com/facebook/react?tab=readme#top', 'facebook', 'react'],
  ])('accepts %s', (url, owner, repo) => {
    expect(parseRepoUrl(url)).toEqual({ owner, repo });
  });

  test.each([
    ['', 'INVALID_URL'],
    ['not a url', 'INVALID_URL'],
    ['https://gitlab.com/foo/bar', 'NOT_GITHUB_URL'],
    ['https://github.com.evil.com/foo/bar', 'NOT_GITHUB_URL'],
    ['https://evil.com/github.com/foo/bar', 'NOT_GITHUB_URL'],
    ['https://api.github.com/repos/foo/bar', 'NOT_GITHUB_URL'],
    ['https://github.com@evil.com/foo/bar', 'INVALID_URL'],
    ['https://user:pass@github.com/foo/bar', 'INVALID_URL'],
    ['https://github.com:8443/foo/bar', 'INVALID_URL'],
    ['ftp://github.com/foo/bar', 'INVALID_URL'],
    ['file:///etc/passwd', 'INVALID_URL'],
    ['javascript:alert(1)', 'INVALID_URL'],
    ['http://localhost/foo/bar', 'NOT_GITHUB_URL'],
    ['http://127.0.0.1/foo/bar', 'NOT_GITHUB_URL'],
    ['http://169.254.169.254/latest/meta-data', 'NOT_GITHUB_URL'],
    ['http://[::1]/foo/bar', 'NOT_GITHUB_URL'],
    ['https://github.com/facebook', 'INVALID_REPO_PATH'],
    ['https://github.com/', 'INVALID_REPO_PATH'],
    ['https://github.com/-bad/repo', 'INVALID_OWNER'],
    ['https://github.com/settings/profile', 'INVALID_OWNER'],
    ['https://github.com/foo/..', 'INVALID_REPO_PATH'],
    ['https://github.com/foo/%2e%2e', 'INVALID_REPO_PATH'], // URL parser normalises encoded dot-segments
    ['https://github.com/foo/bar%2Fbaz', 'INVALID_REPO'],
    ['https://github.com/foo/ba r', 'INVALID_URL'],
    ['https://github.com/foo/bar\\..\\x', 'INVALID_URL'],
    ['https://github.com/foo/%ZZ', 'INVALID_URL'],
    [`https://github.com/foo/${'a'.repeat(400)}`, 'INVALID_URL'],
  ])('rejects %s', (url, code) => {
    expect(() => parseRepoUrl(url)).toThrow(expect.objectContaining({ status: 400, code }));
  });

  test('rejects non-string input (NoSQL-style objects)', () => {
    expect(() => parseRepoUrl({ $gt: '' })).toThrow(expect.objectContaining({ code: 'INVALID_URL' }));
    expect(() => parseRepoUrl(['https://github.com/a/b'])).toThrow(expect.objectContaining({ code: 'INVALID_URL' }));
  });
});

describe('validateOwnerRepo', () => {
  test('accepts valid names', () => {
    expect(validateOwnerRepo('octo', 'demo')).toEqual({ owner: 'octo', repo: 'demo' });
  });
  test.each([
    ['', 'repo'],
    ['owner', ''],
    ['a--b', 'repo'],
    ['owner-', 'repo'],
    ['x'.repeat(40), 'repo'],
    ['owner', 'r'.repeat(101)],
    ['owner', 'bad/repo'],
    ['owner', 'repo.git'],
    [{ $ne: null }, 'repo'],
  ])('rejects %p / %p', (owner, repo) => {
    expect(() => validateOwnerRepo(owner, repo)).toThrow(expect.objectContaining({ status: 400 }));
  });
});
