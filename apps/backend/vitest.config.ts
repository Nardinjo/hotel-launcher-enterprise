import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts', 'tests/teardown.ts'],
    pool: 'forks',
    testTimeout: 20000,
  },
});
