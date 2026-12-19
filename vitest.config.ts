import { defineConfig } from 'vitest/config';

// The workspace packages resolve to their sources (`source` export condition), as under tsx: the
// tests never need a build, nor run against a stale `dist/`.
const conditions = ['source', 'import', 'module', 'node', 'default'];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    projects: [
      { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.ts'] } },
      // The built and packed packages: each file rebuilds dist/ in place, so one file at a time.
      // It still runs alongside the other projects, which is safe only because they never read
      // dist/ (they resolve the `source` condition above); test/unit/boundaries.test.ts keeps
      // any path to dist/ out of test/unit and test/acceptance.
      {
        extends: true,
        test: {
          name: 'package',
          include: ['test/package/**/*.test.ts'],
          fileParallelism: false,
          testTimeout: 180_000,
          hookTimeout: 300_000,
        },
      },
      // Opt-in: runs against a real WXR export named by WP2GRAM_WXR and skips when it is unset.
      {
        extends: true,
        test: {
          name: 'acceptance',
          include: ['test/acceptance/**/*.test.ts'],
          testTimeout: 120_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
