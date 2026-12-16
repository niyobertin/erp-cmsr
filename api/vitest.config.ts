import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./src/test/global-setup.ts'],
    setupFiles: ['./src/test.setup.ts'],
    // Test files share one database and some toggle global RRA codes; running files one at a time keeps
    // them from seeing each other's changes and keeps the timing tests stable (about 2 min in total).
    fileParallelism: false,
    // End-to-end tests with a database and a VSDC can pass 5 s (the default) on a CI runner or a busy machine.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
