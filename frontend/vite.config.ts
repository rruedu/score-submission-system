import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const frontendDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(frontendDir, '..');

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/score-submission-system/',
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(rootDir, 'shared/src'),
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(frontendDir, 'index.html'),
        student: path.resolve(frontendDir, 'student/index.html'),
      },
    },
  },
});
