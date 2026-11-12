import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// esbuild (Vite's default TS compiler) doesn't emit decorator metadata, which
// Nest needs for constructor injection, so SWC compiles the TypeScript instead.
export default defineConfig({
  // Relative to test.root (src/ or test/), so this is the repo's node_modules.
  cacheDir: '../node_modules/.vite',
  test: {
    globals: true,
    root: './src',
    include: ['**/*.spec.ts'],
    environment: 'node',
    coverage: {
      reportsDirectory: '../coverage',
      include: ['**/*.ts'],
    },
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
