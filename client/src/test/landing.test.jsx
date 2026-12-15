import { describe, expect, test } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { anonymous, jsonResponse, mockFetch, renderApp, sampleAnalysis } from './utils.jsx';

describe('Landing page', () => {
  test('renders branding, headline, form and examples', async () => {
    mockFetch(anonymous);
    renderApp('/');
    expect(screen.getByRole('heading', { level: 1, name: /understand a codebase/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/github repository url/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /analyze repository/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'facebook/react' })).toHaveAttribute('href', '/repo/facebook/react');
    expect(screen.getByText(/how it works/i)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /log in/i })).toBeInTheDocument();
  });

  test('shows validation errors without calling the API', async () => {
    const { calls } = mockFetch(anonymous);
    renderApp('/');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /analyze repository/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/enter a github repository url/i);
    await user.type(screen.getByLabelText(/github repository url/i), 'https://gitlab.com/a/b');
    await user.click(screen.getByRole('button', { name: /analyze repository/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/only github\.com/i);
    expect(calls.filter((c) => c.path.startsWith('/api/repos'))).toHaveLength(0);
  });

  test('valid URL navigates to the analysis page and loads data', async () => {
    mockFetch({ ...anonymous, 'GET /api/repos/octo/demo': () => jsonResponse({ success: true, data: sampleAnalysis }) });
    renderApp('/');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/github repository url/i), 'github.com/octo/demo');
    await user.click(screen.getByRole('button', { name: /analyze repository/i }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('octo / demo'));
  });

  test('unknown routes show the not found page', () => {
    mockFetch(anonymous);
    renderApp('/does/not/exist');
    expect(screen.getByRole('heading', { name: /page not found/i })).toBeInTheDocument();
  });
});
