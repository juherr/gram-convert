import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { main } from '../../../packages/wordpress/src/cli/main.js';
import { repoRoot, workspacePackages } from '../../support/workspaces.js';

/**
 * The built packages, run as a user would: a clean `npm run build` (`tsc -b`), then
 * `node packages/wordpress/dist/cli/main.js`, with no `source` condition, compared with the
 * same command run in process on the sources. Everything else in the suite reads the sources.
 */

const PACKAGES = workspacePackages();
const builtCli = join(repoRoot, 'packages', 'wordpress', 'dist', 'cli', 'main.js');
const wxrPath = fileURLToPath(new URL('../../fixtures/wxr/corpus.xml', import.meta.url));

interface Manifest {
  name: string;
  dependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}
const manifest = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;

/** The environment of a user's shell: no `source` condition, no inherited Node options. */
const plainEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  delete env['NODE_OPTIONS'];
  return env;
};

const runBuilt = (...argv: string[]): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, [builtCli, ...argv], { cwd: repoRoot, encoding: 'utf8', env: plainEnv(), maxBuffer: 64 * 1024 * 1024 });

/** The command run in process on the sources, as the rest of the suite does. */
async function runSources(...argv: string[]): Promise<{ status: number; stdout: string; stderr: string }> {
  let stdout = '';
  let stderr = '';
  const status = await main(argv, { stdout: (s) => void (stdout += s), stderr: (s) => void (stderr += s) });
  return { status, stdout, stderr };
}

/** Every file below `dir`, relative path → SHA-256. */
async function snapshot(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = createHash('sha256').update(await readFile(path)).digest('hex');
  }
  return files;
}

describe('the build', () => {
  it('builds every workspace, each referencing exactly the workspaces it depends on', () => {
    const build = manifest(repoRoot).scripts?.['build'] ?? '';
    expect(build).toBe(`tsc -b ${PACKAGES.map((p) => `packages/${p}`).join(' ')}`);
    for (const p of PACKAGES) {
      const dir = join(repoRoot, 'packages', p);
      const tsconfig = JSON.parse(readFileSync(join(dir, 'tsconfig.json'), 'utf8')) as { references?: { path: string }[] };
      const references = (tsconfig.references ?? []).map((r) => r.path.replace(/^\.\.\//, '@wordpress-to-gram/')).sort();
      const internal = Object.keys(manifest(dir).dependencies ?? {}).filter((d) => d.startsWith('@wordpress-to-gram/')).sort();
      expect(references, p).toEqual(internal);
    }
  });
});

describe('the built wp2gram, run by Node without the source condition', () => {
  let tmp: string;

  beforeAll(async () => {
    // A clean build: no dist/ nor build info left from an earlier run can satisfy an import.
    for (const p of PACKAGES) {
      await rm(join(repoRoot, 'packages', p, 'dist'), { recursive: true, force: true });
      await rm(join(repoRoot, 'packages', p, 'tsconfig.tsbuildinfo'), { force: true });
    }
    const build = spawnSync(join(repoRoot, 'node_modules', '.bin', 'tsc'), ['-b', ...PACKAGES.map((p) => `packages/${p}`)], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(build.stdout + build.stderr).toBe('');
    expect(build.status).toBe(0);
    tmp = await mkdtemp(join(tmpdir(), 'wp2gram-built-'));
  }, 180_000);

  afterAll(async () => {
    if (tmp) await rm(tmp, { recursive: true, force: true });
  });

  it('resolves every package to its dist/', () => {
    const script = `for (const p of ${JSON.stringify(PACKAGES.map((p) => `@wordpress-to-gram/${p}`))}) console.log(import.meta.resolve(p));`;
    const resolved = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: join(repoRoot, 'packages', 'wordpress'),
      encoding: 'utf8',
      env: plainEnv(),
    });
    expect(resolved.status).toBe(0);
    expect(resolved.stdout.trim().split('\n')).toEqual(PACKAGES.map((p) => `file://${join(repoRoot, 'packages', p, 'dist', 'index.js')}`));
  });

  it('prints the same inventory as the sources and exits with 0', async () => {
    const built = runBuilt('inventory', wxrPath);
    const sources = await runSources('inventory', wxrPath);
    expect(built.stderr).toBe('');
    expect(built.status).toBe(0);
    expect(sources.status).toBe(0);
    expect(built.stdout).toBe(sources.stdout);
  });

  it('migrates into the same corpus as the sources, byte for byte, and exits with 0', async () => {
    const builtOut = join(tmp, 'built');
    const sourcesOut = join(tmp, 'sources');
    const built = runBuilt('migrate', wxrPath, '--out', builtOut);
    const sources = await runSources('migrate', wxrPath, '--out', sourcesOut);
    expect(built.status).toBe(0);
    expect(sources.status).toBe(0);
    // The summary names the output directory, the only difference between the two runs.
    expect(built.stdout.replaceAll(builtOut, '<out>')).toBe(sources.stdout.replaceAll(sourcesOut, '<out>'));
    const files = await snapshot(builtOut);
    expect(Object.keys(files).length).toBeGreaterThan(10);
    expect(files).toEqual(await snapshot(sourcesOut));
  });

  it('exits with 1 on an unreadable input', () => {
    const run = runBuilt('inventory', join(tmp, 'missing.xml'));
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/^wp2gram: /);
  });

  it('exits with 2 and the usage on an invalid command line', () => {
    const run = runBuilt('transmute');
    expect(run.status).toBe(2);
    expect(run.stderr).toContain('Usage: wp2gram');
  });
});
