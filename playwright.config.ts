import { defineConfig, devices } from '@playwright/test';

// e2e runs the production build under the real CSP (vite preview sends the same header as the Caddy image) against the local mock Operator API.
// E2E_SLOT lets several checkouts run e2e at the same time on different ports (slot 0 is the default 4180 / 5181).
const slot = Number(process.env.E2E_SLOT ?? 0);
export const MOCK_PORT = 4180 + slot * 10; const WEB_PORT = 5181 + slot * 10;

export default defineConfig({
  testDir: 'e2e',
  workers: 1, // one shared mock server; each test resets it
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${WEB_PORT}`, trace: 'retain-on-failure', ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
  webServer: [
    { command: `MOCK_PORT=${MOCK_PORT} MOCK_LATENCY=30 MOCK_ORIGINS=http://127.0.0.1:${WEB_PORT} pnpm mock`, url: `http://127.0.0.1:${MOCK_PORT}/health`, reuseExistingServer: !process.env.CI, timeout: 30_000 },
    { command: `pnpm build && MOCK_URL=http://127.0.0.1:${MOCK_PORT} pnpm preview --port ${WEB_PORT} --strictPort`, url: `http://127.0.0.1:${WEB_PORT}`, reuseExistingServer: !process.env.CI, timeout: 120_000 },
  ],
});
