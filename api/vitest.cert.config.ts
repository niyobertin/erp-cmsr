import { defineConfig } from 'vitest/config';

/** Certification run (CMSR-83): `pnpm cert:run` (all) or `pnpm cert:run T06`. Same database and set-up as the unit tests. */
export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./src/test/global-setup.ts'],
    setupFiles: ['./src/test.setup.ts'],
    include: ['src/certification/**/*.cert.test.ts'],
    fileParallelism: false,
    testTimeout: 120_000,
  },
});
