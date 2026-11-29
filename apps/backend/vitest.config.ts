import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts', 'tests/teardown.ts'],
    pool: 'forks',
    testTimeout: 20000,
    coverage: {
      include: ['src/**'],
      exclude: ['src/server.ts', 'src/database/cli.ts', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      // A floor, not a goal: CI fails when coverage drops below what the suite reaches today.
      thresholds: { lines: 92, statements: 88, functions: 90, branches: 75 },
    },
  },
});
