import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration tests share one Postgres schema, so run files one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
