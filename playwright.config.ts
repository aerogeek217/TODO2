import { defineConfig, devices } from '@playwright/test';

// The server's port for this run (`PW_PREVIEW=1` serves `dist/` via `vite preview`).
// `PW_PORT` lets two checkouts run their suites at once without colliding.
const preview = process.env.PW_PREVIEW === '1';
const port = Number(process.env.PW_PORT ?? (preview ? 4173 : 5173));
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error(`PW_PORT must be a port number, got "${process.env.PW_PORT}"`);
}
const origin = `http://localhost:${port}`;

// Each test's time limit in ms (Playwright's default is 30 s). `PW_TIMEOUT`
// raises it for a machine whose Chromium draws no frame for minutes after
// launch (`npm run test:e2e:local` sets 300 s); a `--timeout` flag still wins.
const DEFAULT_TIMEOUT_MS = 30_000;
const timeout = Number(process.env.PW_TIMEOUT || DEFAULT_TIMEOUT_MS);
if (!Number.isInteger(timeout) || timeout < 0) {
  throw new Error(`PW_TIMEOUT must be a whole number of milliseconds (0 = no limit), got "${process.env.PW_TIMEOUT}"`);
}

export default defineConfig({
  testDir: './e2e',
  timeout,
  // A run empties its output folder first: one per port, so two runs at once
  // (another checkout's, or a single probe spec beside a full run) don't
  // delete each other's traces.
  outputDir: `test-results/port-${port}`,
  // Every test gets its own browser context (fresh IndexedDB), so tests
  // within a spec spread across workers instead of one long spec setting
  // the suite's wall time.
  fullyParallel: true,
  // CI retries a failed test once so its log says flaky or failed, and
  // fails the run either way: a test that only passes on retry blocks the deploy.
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: Boolean(process.env.CI),
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: preview
      ? `npx vite preview --port ${port} --strictPort`
      : `npm run dev -- --port ${port} --strictPort`,
    url: origin,
    reuseExistingServer: !process.env.CI && !preview,
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: [/mobile-smoke\.spec\.ts/],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'chromium-mobile',
      testMatch: /mobile-smoke\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
});
