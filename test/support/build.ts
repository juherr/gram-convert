import { spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { repoRoot, workspacePackages } from './workspaces.js';

/**
 * A clean build of every workspace package: their `dist/` and build info removed, then `tsc -b`,
 * so no output of an earlier run can satisfy an import. Returns tsc's output and exit status.
 * The tests of the `package` project run one file at a time, since each rebuilds in place.
 */
export async function cleanBuild(): Promise<{ status: number | null; output: string }> {
  const packages = workspacePackages();
  for (const p of packages) {
    await rm(join(repoRoot, 'packages', p, 'dist'), { recursive: true, force: true });
    await rm(join(repoRoot, 'packages', p, 'tsconfig.tsbuildinfo'), { force: true });
  }
  const build = spawnSync(join(repoRoot, 'node_modules', '.bin', 'tsc'), ['-b', ...packages.map((p) => `packages/${p}`)], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 180_000,
  });
  return { status: build.status, output: build.stdout + build.stderr };
}
