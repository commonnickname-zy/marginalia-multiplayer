import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: [
    {
      command: 'npm run dev',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env['CI'],
    },
    {
      // Throwaway migrated and seeded D1 plus the Worker; Playwright accepts the 401 as "up".
      // Never reused: a running `npm run dev:api` would be a different, unseeded database.
      command: 'node e2e/backend.mjs',
      url: 'http://127.0.0.1:8787/api/me',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
