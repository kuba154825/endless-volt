import { defineConfig } from 'vitest/config';
export default defineConfig({
  base: './',
  server: { port: 5173 },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { include: ['tests/**/*.test.ts', '.tmp/*.test.ts'], testTimeout: 60000 },
});
