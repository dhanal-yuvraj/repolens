'use strict';

const { test, expect } = require('@playwright/test');

test('mobile layout: collapsible navigation and readable analysis', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Toggle navigation' });
  await expect(toggle).toBeVisible();
  await expect(page.getByRole('link', { name: 'Log in' })).toBeHidden();
  await toggle.click();
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();

  await page.goto('/repo/e2e-org/mobile');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('mobile');
  // No horizontal overflow on a phone-sized viewport.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.getByRole('tab', { name: 'Files' }).click();
  await expect(page.locator('ul.tree')).toBeVisible();
});
