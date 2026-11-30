import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const target = 'http://127.0.0.1:4000';

export default defineConfig({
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
