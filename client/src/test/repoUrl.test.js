import { describe, expect, test } from 'vitest';
import { parseGithubUrl } from '../utils/repoUrl.js';
import { safeRedirect } from '../utils/redirect.js';
import { resolveRelative } from '../utils/readme.js';
import { buildTree } from '../utils/tree.js';
import { safeUrl } from '../utils/safeUrl.js';

describe('parseGithubUrl', () => {
  test.each([
    ['https://github.com/facebook/react', { owner: 'facebook', repo: 'react' }],
    ['github.com/vercel/next.js', { owner: 'vercel', repo: 'next.js' }],
    ['https://github.com/a/b.git', { owner: 'a', repo: 'b' }],
  ])('parses %s', (input, expected) => expect(parseGithubUrl(input)).toEqual(expected));

  test.each(['', 'https://gitlab.com/a/b', 'https://github.com/a', 'javascript:alert(1)', 'https://user@github.com/a/b', 'https://github.com/-x/y'])(
    'rejects %s',
    (input) => expect(parseGithubUrl(input).error).toBeTruthy(),
  );
});

describe('safeRedirect', () => {
  test('only allows internal paths', () => {
    expect(safeRedirect('/saved')).toBe('/saved');
    expect(safeRedirect('//evil.com')).toBe('/dashboard');
    expect(safeRedirect('https://evil.com')).toBe('/dashboard');
    expect(safeRedirect(undefined)).toBe('/dashboard');
  });
});

describe('resolveRelative', () => {
  test('resolves README-relative paths', () => {
    expect(resolveRelative('README.md', 'docs/a.png')).toBe('docs/a.png');
    expect(resolveRelative('docs/README.md', '../img/a.png')).toBe('img/a.png');
    expect(resolveRelative('docs/README.md', './b.md#x')).toBe('docs/b.md');
    expect(resolveRelative('docs/README.md', '/root.md')).toBe('root.md');
  });
});

describe('buildTree', () => {
  test('nests paths and keeps types', () => {
    const root = buildTree([{ path: 'a', type: 'dir' }, { path: 'a/b.js', type: 'file', size: 3 }, { path: 'c.md', type: 'file', size: 1 }]);
    expect([...root.children.keys()]).toEqual(['a', 'c.md']);
    expect(root.children.get('a').children.get('b.js')).toMatchObject({ path: 'a/b.js', type: 'file', size: 3 });
  });
});

describe('safeUrl', () => {
  test.each(['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.com/x'])('blocks %s', (u) => {
    expect(safeUrl(u)).toBe('');
  });
  test('keeps safe URLs and resolves relative ones', () => {
    expect(safeUrl('https://example.com')).toBe('https://example.com');
    expect(safeUrl('#install')).toBe('#install');
    expect(safeUrl('docs/a.md', (u) => 'R:' + u)).toBe('R:docs/a.md');
  });
});
