import { describe, expect, test } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { anonymous, jsonResponse, mockFetch, renderApp, signedIn } from './utils.jsx';

const user1 = { id: 'u1', email: 'a@example.com', username: 'alice', createdAt: '2026-01-01T00:00:00Z' };

describe('Login and registration', () => {
  test('login form validates input before submitting', async () => {
    const { calls } = mockFetch(anonymous);
    renderApp('/login');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: /^log in$/i }));
    expect(screen.getByText(/enter a valid email/i)).toBeInTheDocument();
    expect(screen.getByText(/enter your password/i)).toBeInTheDocument();
    expect(calls.filter((c) => c.path === '/api/auth/login')).toHaveLength(0);
  });

  test('shows server errors for wrong credentials', async () => {
    mockFetch({ ...anonymous, 'POST /api/auth/login': () => jsonResponse({ success: false, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' }, 401) });
    renderApp('/login');
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText('Email'), 'a@example.com');
    await u.type(screen.getByLabelText('Password'), 'wrongpass1');
    await u.click(screen.getByRole('button', { name: /^log in$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid email or password/i);
  });

  test('successful login redirects to the dashboard', async () => {
    mockFetch({
      ...anonymous,
      'POST /api/auth/login': () => jsonResponse({ success: true, data: { user: user1 } }),
      ...{},
      'GET /api/saved*': () => jsonResponse({ success: true, data: { items: [], pagination: { page: 1, totalPages: 1 } } }),
      'GET /api/history*': () => jsonResponse({ success: true, data: { items: [], pagination: { page: 1, totalPages: 1 } } }),
    });
    renderApp('/login');
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText('Email'), 'a@example.com');
    await u.type(screen.getByLabelText('Password'), 'password123');
    await u.click(screen.getByRole('button', { name: /^log in$/i }));
    expect(await screen.findByRole('heading', { name: /hi, alice/i })).toBeInTheDocument();
  });

  test('registration enforces password rules client-side', async () => {
    const { calls } = mockFetch(anonymous);
    renderApp('/register');
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText('Email'), 'b@example.com');
    await u.type(screen.getByLabelText('Username'), 'bob');
    await u.type(screen.getByLabelText('Password'), 'onlyletters');
    await u.click(screen.getByRole('button', { name: /create account/i }));
    expect(screen.getByText(/at least one letter and one number/i)).toBeInTheDocument();
    expect(calls.filter((c) => c.path === '/api/auth/register')).toHaveLength(0);
  });

  test('registration surfaces duplicate-email errors', async () => {
    mockFetch({ ...anonymous, 'POST /api/auth/register': () => jsonResponse({ success: false, code: 'EMAIL_TAKEN', message: 'An account with this email already exists' }, 409) });
    renderApp('/register');
    const u = userEvent.setup();
    await u.type(await screen.findByLabelText('Email'), 'b@example.com');
    await u.type(screen.getByLabelText('Username'), 'bob');
    await u.type(screen.getByLabelText('Password'), 'password123');
    await u.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/i);
  });

  test('protected pages redirect anonymous users to login', async () => {
    mockFetch(anonymous);
    renderApp('/saved');
    expect(await screen.findByRole('heading', { name: /^log in$/i })).toBeInTheDocument();
  });

  test('navbar shows the signed-in user and logs out', async () => {
    let loggedIn = true;
    mockFetch({
      'GET /api/auth/me': () => (loggedIn ? signedIn()['GET /api/auth/me']() : anonymous['GET /api/auth/me']()),
      'POST /api/auth/logout': () => {
        loggedIn = false;
        return jsonResponse({ success: true, data: null });
      },
    });
    renderApp('/');
    const u = userEvent.setup();
    expect(await screen.findByText('alice')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: /log out/i }));
    await waitFor(() => expect(screen.getByRole('link', { name: /log in/i })).toBeInTheDocument());
  });
});
