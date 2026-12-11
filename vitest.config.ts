import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/api/test/**/*.test.ts', 'apps/worker/test/**/*.test.ts'],
    // Database tests share one schema, so test files run one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
