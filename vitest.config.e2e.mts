import { defineConfig, mergeConfig } from 'vitest/config';
import baseConfig from './vitest.config.mjs';

export default mergeConfig(
  baseConfig,
  defineConfig({
    test: {
      root: './test',
      include: ['**/*.e2e-spec.ts'],
    },
  }),
);
