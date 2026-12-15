import { describe, expect, test } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { anonymous, jsonResponse, mockFetch, renderApp, sampleAnalysis, signedIn } from './utils.jsx';

const ok = (data) => () => jsonResponse({ success: true, data, message: 'ok' });

describe('Analysis page', () => {
  test('shows a loading state, then the repository overview', async () => {
    let resolve;
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': () => new Promise((r) => { resolve = r; }) });
    renderApp('/repo/octo/demo');
    expect(await screen.findByLabelText(/loading repository analysis/i)).toBeInTheDocument();
    await waitFor(() => expect(typeof resolve).toBe('function'));
    resolve(jsonResponse({ success: true, data: sampleAnalysis }));
    expect(await screen.findByText('A demo repository')).toBeInTheDocument();
    expect(screen.getByTitle('12,345')).toHaveTextContent('12.3K'); // stars (compact, exact in tooltip)
    expect(screen.getByRole('link', { name: /view on github/i })).toHaveAttribute('href', 'https://github.com/octo/demo');
    expect(screen.getByRole('table')).toHaveTextContent('JavaScript');
    expect(screen.getByText(/measures languages by bytes/i)).toBeInTheDocument();
    expect(screen.getByText('Initial commit')).toBeInTheDocument();
  });

  test('renders an error state for missing repositories with retry', async () => {
    mockFetch({ ...anonymous, 'GET /api/repos/octo/missing': () => jsonResponse({ success: false, code: 'REPO_NOT_FOUND', message: 'Repository not found.' }, 404) });
    renderApp('/repo/octo/missing');
    expect(await screen.findByText(/repository not found/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  test('shows a clear rate-limit message', async () => {
    mockFetch({
      ...anonymous,
      'GET /api/repos/octo/demo': () =>
        jsonResponse({ success: false, code: 'RATE_LIMITED', message: 'Too many repository analyses.', retryAfterSec: 120 }, 429, { 'Retry-After': '120' }),
    });
    renderApp('/repo/octo/demo');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/slow down/i);
    expect(alert).toHaveTextContent(/2 minutes/i);
  });

  test('shows GitHub quota errors distinctly', async () => {
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': () => jsonResponse({ success: false, code: 'GITHUB_RATE_LIMITED', message: 'x', retryAfterSec: 30 }, 503) });
    renderApp('/repo/octo/demo');
    expect(await screen.findByText(/github api limit reached/i)).toBeInTheDocument();
  });

  test('flags stale cached data', async () => {
    const stale = { ...sampleAnalysis, meta: { ...sampleAnalysis.meta, cached: true, stale: true, staleMessage: 'GitHub could not be reached, so this analysis may be outdated.' } };
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': ok(stale) });
    renderApp('/repo/octo/demo');
    expect(await screen.findByText(/may be outdated\./i)).toBeInTheDocument();
  });

  test('README is rendered safely (no scripts, handlers or javascript: links)', async () => {
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': ok(sampleAnalysis) });
    const { container } = renderApp('/repo/octo/demo?tab=readme');
    expect(await screen.findByRole('heading', { name: 'Demo Project' })).toBeInTheDocument();
    expect(screen.getByText('world').tagName).toBe('STRONG');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(window.__pwned).toBeUndefined();
    const bad = screen.getByText('bad').closest('a');
    expect(bad?.getAttribute('href') || '').not.toMatch(/javascript:/i);
    expect(screen.getByText('docs').closest('a')).toHaveAttribute('href', 'https://github.com/octo/demo/blob/main/docs/guide.md');
  });

  test('shows a helpful message when there is no README', async () => {
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': ok({ ...sampleAnalysis, readme: null }) });
    renderApp('/repo/octo/demo?tab=readme');
    expect(await screen.findByText(/no readme found/i)).toBeInTheDocument();
  });

  test('file tree folders expand and collapse', async () => {
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': ok(sampleAnalysis) });
    renderApp('/repo/octo/demo?tab=files');
    const user = userEvent.setup();
    const toggle = await screen.findByRole('button', { name: /expand src/i });
    expect(screen.queryByText('index.js')).toBeNull();
    await user.click(toggle);
    expect(screen.getByText('index.js')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /collapse src/i }));
    expect(screen.queryByText('index.js')).toBeNull();
  });

  test('switching tabs shows commits and contributors', async () => {
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': ok(sampleAnalysis) });
    renderApp('/repo/octo/demo');
    const user = userEvent.setup();
    await screen.findByText('A demo repository');
    await user.click(screen.getByRole('tab', { name: 'Contributors' }));
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: 'alice' })).toHaveAttribute('href', 'https://github.com/alice');
    await user.click(screen.getByRole('tab', { name: 'Commits' }));
    expect(within(screen.getByRole('tabpanel')).getByRole('link', { name: /commit aaaaaaa/i })).toBeInTheDocument();
  });

  test('AI tab shows the not-configured state', async () => {
    mockFetch({
      ...anonymous,
      'GET /api/repos/octo/demo': ok(sampleAnalysis),
      'GET /api/ai/status': ok({ configured: false, model: null, actions: [] }),
    });
    renderApp('/repo/octo/demo?tab=ai');
    expect(await screen.findByText(/ai assistant is not configured/i)).toBeInTheDocument();
  });

  test('AI tab generates an insight with a disclaimer', async () => {
    const { calls } = mockFetch({
      ...anonymous,
      'GET /api/repos/octo/demo': ok(sampleAnalysis),
      'GET /api/ai/status': ok({ configured: true, model: 'gemini-test', actions: [{ id: 'explain', label: 'Explain this repository' }] }),
      'POST /api/ai/octo/demo': ok({ action: 'explain', content: '## Summary\nIt is a demo.', disclaimer: 'AI-generated; verify.', model: 'gemini-test', cached: false, generatedAt: '2026-12-15T00:00:00Z' }),
    });
    renderApp('/repo/octo/demo?tab=ai');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Explain this repository' }));
    expect(await screen.findByRole('heading', { name: 'Summary' })).toBeInTheDocument();
    expect(screen.getByText(/AI-generated; verify/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST').body).toEqual({ action: 'explain' });
  });

  test('AI output never loads images and only links to github.com', async () => {
    const content = 'See [docs](https://github.com/octo/demo/wiki) and [phish](https://evil.example.com/login).\n\n![tracker](https://evil.example.com/pixel.png)';
    mockFetch({
      ...anonymous,
      'GET /api/repos/octo/demo': ok(sampleAnalysis),
      'GET /api/ai/status': ok({ configured: true, model: 'gemini-test', actions: [{ id: 'explain', label: 'Explain this repository' }] }),
      'POST /api/ai/octo/demo': ok({ action: 'explain', content, disclaimer: 'AI-generated; verify.', model: 'gemini-test', cached: false, generatedAt: '2026-12-15T00:00:00Z' }),
    });
    const { container } = renderApp('/repo/octo/demo?tab=ai');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Explain this repository' }));
    expect(await screen.findByRole('link', { name: 'docs' })).toHaveAttribute('href', 'https://github.com/octo/demo/wiki');
    expect(screen.queryByRole('link', { name: 'phish' })).not.toBeInTheDocument();
    expect(screen.getByText('phish')).toBeInTheDocument();
    expect(container.querySelector('.ai-result img, img[src*="evil"]')).toBeNull();
    expect(screen.getByText('[image: tracker]')).toBeInTheDocument();
  });

  test('sections that failed to load are labelled as unavailable, not empty', async () => {
    const partial = { ...sampleAnalysis, tree: null, warnings: [{ section: 'tree', code: 'GITHUB_UNAVAILABLE' }] };
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': ok(partial) });
    renderApp('/repo/octo/demo?tab=files');
    expect(await screen.findByText(/file tree could not be loaded/i)).toBeInTheDocument();
  });

  test('signed-in users can save a repository', async () => {
    const { calls } = mockFetch({
      ...signedIn(),
      'GET /api/repos/octo/demo': ok(sampleAnalysis),
      'GET /api/saved/check/octo/demo': ok({ saved: false, id: null }),
      'POST /api/saved': () => jsonResponse({ success: true, data: { id: 'abc123abc123abc123abc123' } }, 201),
    });
    renderApp('/repo/octo/demo');
    const user = userEvent.setup();
    const btn = await screen.findByRole('button', { name: /save/i });
    await user.click(btn);
    await waitFor(() => expect(screen.getByRole('button', { name: /saved/i })).toHaveAttribute('aria-pressed', 'true'));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/saved').body).toEqual({ owner: 'octo', repo: 'demo' });
  });
});
