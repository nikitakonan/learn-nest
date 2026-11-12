import { defineConfig, mergeConfig } from 'vitest/config';
import baseConfig from './vitest.config.mjs';

export default mergeConfig(
  baseConfig,
  defineConfig({
    test: {
      root: './test',
      include: ['**/*.e2e-spec.ts'],
      // Starts a PostGIS container (needs Docker) and points the app at it.
      globalSetup: ['./setup/global-setup.ts'],
      setupFiles: ['./setup/env.ts'],
      // The test files share one database and empty it between tests.
      fileParallelism: false,
      testTimeout: 15_000,
      hookTimeout: 30_000,
    },
  }),
);
