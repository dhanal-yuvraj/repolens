'use strict';

const { test, expect } = require('@playwright/test');

test.describe('Repository analysis flow', () => {
  test('analyze a repository from the landing page and explore sections', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Understand a codebase');

    await page.getByLabel('GitHub repository URL').fill('https://github.com/e2e-org/sample');
    await page.getByRole('button', { name: 'Analyze repository' }).click();

    await expect(page).toHaveURL(/\/repo\/e2e-org\/sample$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('sample');
    await expect(page.getByText('Fixture repository e2e-org/sample for automated tests')).toBeVisible();
    await expect(page.getByTitle('4,321')).toHaveText('4,321');
    await expect(page.getByRole('cell', { name: 'JavaScript' })).toBeVisible();
    await expect(page.getByText('Fixture commit number 1', { exact: true }).first()).toBeVisible();

    // Files tab: expand / collapse
    await page.getByRole('tab', { name: 'Files' }).click();
    await page.getByRole('button', { name: 'Expand src' }).click();
    await expect(page.getByText('index.js', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Collapse src' }).click();
    await expect(page.getByText('index.js', { exact: true })).toBeHidden();

    // Commits & contributors tabs
    await page.getByRole('tab', { name: 'Commits' }).click();
    await expect(page.getByRole('tabpanel').getByRole('listitem')).toHaveCount(30);
    await page.getByRole('tab', { name: 'Contributors' }).click();
    await expect(page.getByRole('tabpanel').getByRole('link', { name: 'alice' })).toHaveAttribute('href', 'https://github.com/alice');
  });

  test('README renders formatted Markdown without executing embedded scripts', async ({ page }) => {
    await page.goto('/repo/e2e-org/sample?tab=readme');
    await expect(page.getByRole('heading', { name: 'Sample Project' })).toBeVisible();
    await expect(page.locator('.readme strong', { hasText: 'fixture' })).toBeVisible();
    await expect(page.locator('.readme script')).toHaveCount(0);
    await expect(page.locator('.readme [onerror]')).toHaveCount(0);
    expect(await page.evaluate(() => window.__readmeXss)).toBeUndefined();
  });

  test('AI assistant generates an explanation with a disclaimer', async ({ page }) => {
    await page.goto('/repo/e2e-org/sample?tab=ai');
    await page.getByRole('button', { name: 'Explain this repository' }).click();
    await expect(page.getByRole('heading', { name: 'Summary' })).toBeVisible();
    await expect(page.getByText('AI-generated.', { exact: false }).first()).toBeVisible();
  });

  test('shows loading skeleton then content', async ({ page }) => {
    await page.goto('/repo/e2e-org/loading-check');
    // The skeleton is shown while the API fetches from (mock) GitHub.
    await expect(page.getByText(/Analyzing/)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('loading-check');
  });

  test('invalid URL shows a validation error', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('GitHub repository URL').fill('https://gitlab.com/foo/bar');
    await page.getByRole('button', { name: 'Analyze repository' }).click();
    await expect(page.getByRole('alert')).toContainText('Only github.com');
    await expect(page).toHaveURL(/\/$/);
  });

  test('missing repository shows an error state', async ({ page }) => {
    await page.goto('/repo/missing/nothing-here');
    await expect(page.getByText('Repository not found')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  test('empty repository shows empty states', async ({ page }) => {
    await page.goto('/repo/e2e-org/empty');
    await expect(page.getByText('No languages detected')).toBeVisible();
    await page.getByRole('tab', { name: 'README' }).click();
    await expect(page.getByText('No README found')).toBeVisible();
  });

  test('GitHub rate limit is explained to the user', async ({ page }) => {
    await page.goto('/repo/ratelimited/anything');
    await expect(page.getByText('GitHub API limit reached')).toBeVisible();
  });
});
