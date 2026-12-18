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
