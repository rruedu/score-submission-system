import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(rootDir, 'shared/src'),
      '@gas': path.resolve(rootDir, 'gas/src'),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'gas',
          include: ['gas/tests/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'frontend',
          include: ['frontend/tests/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['frontend/tests/setup.ts'],
          testTimeout: 15_000,
        },
      },
    ],
  },
});
