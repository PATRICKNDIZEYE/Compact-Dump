import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// App version + short git hash: shown in error reports so a crash can be tied to a build.
const build = (() => {
  try { return execSync('git rev-parse --short=8 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return process.env.FLLARE_BUILD || 'dev'; }
})();
const version = `${(JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as { version: string }).version}+${build}`;

const target = 'http://127.0.0.1:4000';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  build: {
    rolldownOptions: {
      output: {
        // React and the UI primitives change rarely: their own long-cached chunks keep app releases small.
        codeSplitting: { groups: [
          { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 20 },
          { name: 'radix', test: /node_modules[\\/](@radix-ui|radix-ui|@floating-ui|react-remove-scroll|aria-hidden)[\\/]/, priority: 10 },
        ] },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/jmap': target,
      '/.well-known': target,
      '/api': target,
      '/health': target,
    },
  },
  test: { environment: 'node' },
});
