'use strict';

const { test, expect } = require('@playwright/test');

test('register, save a repository, view history, log out and log back in', async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`;

  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Username').fill('e2euser');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Hi, e2euser' })).toBeVisible();

  // Analyze and save
  await page.goto('/repo/e2e-org/saved-one');
  await page.getByRole('button', { name: /Save/ }).click();
  await expect(page.getByRole('button', { name: /Saved/ })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('link', { name: 'Saved', exact: true }).click();
  await expect(page.getByRole('link', { name: 'e2e-org/saved-one' })).toBeVisible();

  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByRole('link', { name: 'e2e-org/saved-one' })).toBeVisible();

  // Remove from saved
  await page.getByRole('link', { name: 'Saved', exact: true }).click();
  await page.getByRole('button', { name: 'Remove e2e-org/saved-one' }).click();
  await expect(page.getByText('Nothing saved yet')).toBeVisible();

  // Log out, protected pages redirect, log back in
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.goto('/saved');
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('wrong-password-1');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid email or password');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/saved$/);
});
