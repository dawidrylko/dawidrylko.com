import { defineConfig, devices } from '@playwright/test';

// End-to-end / a11y smoke tests run against the built site served by
// `astro preview` (dist/). CI builds dist once and reuses it here.
const PORT = 4321;
const BASE_URL = `http://localhost:${PORT}`;

// page.route() cannot stop a hit gtag.js sends while the page unloads, so the
// measurement hosts are made unresolvable for the whole browser instead.
const MEASUREMENT_HOSTS = [
  'google-analytics.com',
  '*.google-analytics.com',
  'analytics.google.com',
  '*.analytics.google.com',
];
const BLOCK_MEASUREMENT = `--host-resolver-rules=${MEASUREMENT_HOSTS.map(host => `MAP ${host} ~NOTFOUND`).join(',')}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    launchOptions: { args: [BLOCK_MEASUREMENT] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm preview',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
