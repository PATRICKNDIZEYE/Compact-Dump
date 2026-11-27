import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const target = 'http://127.0.0.1:4000';

export default defineConfig({
  plugins: [react()],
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
