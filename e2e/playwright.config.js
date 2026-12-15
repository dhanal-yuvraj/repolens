'use strict';

/**
 * End-to-end tests. Starts three processes:
 *   - mock upstream (GitHub + Gemini fixtures) on :4010
 *   - API on :5055 pointed at the mock, using an isolated MongoDB database
 *   - Vite dev server on :5174 proxying /api to the API
 * Requires MongoDB (E2E_MONGO_URI, default mongodb://127.0.0.1:27017/repolens_e2e).
 * Browser: bundled Chromium (`npx playwright install chromium`) or set PW_CHANNEL=msedge / chrome.
 */
const { defineConfig, devices } = require('@playwright/test');
const path = require('node:path');

const root = path.join(__dirname, '..');
const MONGO = process.env.E2E_MONGO_URI || 'mongodb://127.0.0.1:27017/repolens_e2e';
const channel = process.env.PW_CHANNEL || undefined;

module.exports = defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30000,
  expect: { timeout: 8000 },
  reporter: [['list'], ['html', { outputFolder: './report', open: 'never' }]],
  globalSetup: require.resolve('./global-setup.js'),
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel }, testIgnore: /mobile\.spec/ },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel }, testMatch: /mobile\.spec/ },
  ],
  webServer: [
    {
      command: 'node tools/mock-upstream/server.js',
      cwd: root,
      url: 'http://127.0.0.1:4010/__health',
      env: { MOCK_PORT: '4010', MOCK_LATENCY_MS: '30' },
      reuseExistingServer: false,
    },
    {
      command: 'node server/src/server.js',
      cwd: root,
      url: 'http://127.0.0.1:5055/api/ready',
      env: {
        NODE_ENV: 'development',
        PORT: '5055',
        MONGO_URI: MONGO,
        JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e-secret',
        GITHUB_API_BASE_URL: 'http://127.0.0.1:4010',
        GEMINI_API_BASE_URL: 'http://127.0.0.1:4010',
        GEMINI_API_KEY: 'mock-key',
        CORS_ORIGINS: 'http://localhost:5174',
        RATE_LIMIT_GENERAL_POINTS: '5000',
        RATE_LIMIT_ANALYSIS_POINTS: '500',
        RATE_LIMIT_AUTH_POINTS: '200',
        RATE_LIMIT_AI_POINTS: '100',
        LOG_LEVEL: 'warn',
      },
      reuseExistingServer: false,
      timeout: 30000,
    },
    {
      command: 'npm run dev -w client -- --port 5174',
      cwd: root,
      url: 'http://localhost:5174',
      env: { VITE_API_PROXY_TARGET: 'http://127.0.0.1:5055' },
      reuseExistingServer: false,
      timeout: 60000,
    },
  ],
});
