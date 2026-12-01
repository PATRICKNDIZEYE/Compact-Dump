import { defineConfig, devices } from '@playwright/test';

// e2e runs the production build under the real CSP (vite preview sends the same header as the Caddy image) against the local mock Operator API.
export default defineConfig({
  testDir: 'e2e',
  workers: 1, // one shared mock server; each test resets it
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:5181', trace: 'retain-on-failure', ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
  webServer: [
    { command: 'MOCK_LATENCY=30 pnpm mock', url: 'http://127.0.0.1:4100/healthz', reuseExistingServer: !process.env.CI, timeout: 30_000 },
    { command: 'pnpm build && pnpm preview --strictPort', url: 'http://127.0.0.1:5181', reuseExistingServer: !process.env.CI, timeout: 120_000 },
  ],
});
