import { defineConfig, type Plugin } from 'vitest/config';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { buildCsp } from './csp.ts';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const mock = process.env.MOCK_URL || 'http://127.0.0.1:4180';

// Serves the built index.html with a fresh CSP nonce per request, the way the Caddy image does.
const previewCsp = (): Plugin => ({
  name: 'preview-csp',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = (req.url ?? '/').split('?')[0]!;
      if (req.method !== 'GET' || /\.[a-z0-9]+$/i.test(url) || url.startsWith('/operator-api')) return next();
      const nonce = randomBytes(16).toString('base64');
      const html = readFileSync(path.resolve(import.meta.dirname, 'dist/index.html'), 'utf8').replace('__CSP_NONCE__', nonce);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': buildCsp(nonce), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
      res.end(html);
    });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), previewCsp()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  server: {
    host: '127.0.0.1',
    port: 5180,
    // Same-origin path to the Operator API: the browser never talks cross-origin, so cookies stay host-only.
    proxy: { '/operator-api': { target: process.env.OPERATOR_UPSTREAM || mock, rewrite: (p) => p.replace(/^\/operator-api/, '') } },
  },
  preview: {
    host: '127.0.0.1',
    port: 5181,
    proxy: { '/operator-api': { target: process.env.OPERATOR_UPSTREAM || mock, rewrite: (p) => p.replace(/^\/operator-api/, '') } },
  },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}', 'mock/**/*.test.ts', 'csp.test.ts'], exclude: ['e2e/**', 'node_modules/**'] },
});
