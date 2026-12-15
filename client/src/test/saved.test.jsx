import { describe, expect, test } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jsonResponse, mockFetch, renderApp, signedIn } from './utils.jsx';

const item = (id, name) => ({ id, owner: 'octo', name, fullName: `octo/${name}`, description: `${name} repo`, language: 'Go', stars: 5, savedAt: '2026-12-01T00:00:00Z' });

describe('Saved repositories page', () => {
  test('lists saved repositories and removes one', async () => {
    let items = [item('id1', 'alpha'), item('id2', 'beta')];
    const { calls } = mockFetch({
      ...signedIn(),
      'GET /api/saved*': () => jsonResponse({ success: true, data: { items, pagination: { page: 1, limit: 10, total: items.length, totalPages: 1 } } }),
      'DELETE /api/saved/id1': () => {
        items = items.filter((i) => i.id !== 'id1');
        return jsonResponse({ success: true, data: { id: 'id1' } });
      },
    });
    renderApp('/saved');
    const u = userEvent.setup();
    expect(await screen.findByRole('link', { name: 'octo/alpha' })).toHaveAttribute('href', '/repo/octo/alpha');
    await u.click(screen.getByRole('button', { name: /remove octo\/alpha/i }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'octo/alpha' })).toBeNull());
    expect(screen.getByRole('link', { name: 'octo/beta' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/saved/id1')).toBe(true);
  });

  test('shows an empty state', async () => {
    mockFetch({ ...signedIn(), 'GET /api/saved*': () => jsonResponse({ success: true, data: { items: [], pagination: { page: 1, totalPages: 1 } } }) });
    renderApp('/saved');
    expect(await screen.findByText(/nothing saved yet/i)).toBeInTheDocument();
  });

  test('history page supports clearing with confirmation', async () => {
    let items = [{ ...item('h1', 'gamma'), count: 3, lastAnalyzedAt: '2026-12-01T00:00:00Z' }];
    mockFetch({
      ...signedIn(),
      'GET /api/history*': () => jsonResponse({ success: true, data: { items, pagination: { page: 1, totalPages: 1 } } }),
      'DELETE /api/history': () => {
        items = [];
        return jsonResponse({ success: true, data: { deleted: 1 } });
      },
    });
    renderApp('/history');
    const u = userEvent.setup();
    expect(await screen.findByText(/3 times/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: /clear history/i }));
    await u.click(screen.getByRole('button', { name: /^clear$/i }));
    expect(await screen.findByText(/no history yet/i)).toBeInTheDocument();
  });
});
