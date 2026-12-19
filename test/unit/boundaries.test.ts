import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { workspacePackages } from '../support/workspaces.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Every `.ts` file under a `src/` directory of `dir`, as dependency-cruiser names it (POSIX, from the root). */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(join(dir, e.name)) : e.name.endsWith('.ts') ? [relative(root, join(dir, e.name)).split('\\').join('/')] : [],
  );
}

/** The packages of ADR-0001: every workspace the root manifest declares. */
const PACKAGES = workspacePackages();

/** Every `.ts` source file of every package. */
const sourceFiles = () => PACKAGES.flatMap((p) => filesUnder(join(root, 'packages', p, 'src')));

interface CruiseResult {
  modules: { source: string; dependencies: { resolved: string }[] }[];
  summary: { totalCruised: number; violations: { rule: { name: string }; from: string; to: string }[] };
}

/**
 * The package boundaries of ADR-0001, checked by dependency-cruiser (`.dependency-cruiser.cjs`).
 * Its default TypeScript parser reads nothing under TypeScript 7.0 and still reports success, so
 * the cruise must also have read every source file.
 */
describe('tests outside the package project', () => {
  // The package project deletes and rebuilds dist/ while the others run (vitest.config.ts).
  it('never read a built dist/', () => {
    const files = ['unit', 'acceptance'].flatMap((d) => filesUnder(join(root, 'test', d)));
    expect(files.length).toBeGreaterThan(40);
    const readers = files.filter((f) => /packages\/[\w-]+\/dist\b|['"`]dist['"`/]/.test(readFileSync(join(root, f), 'utf8')));
    expect(readers).toEqual([]);
  });
});

describe('package boundaries', () => {
  const run = spawnSync(join(root, 'node_modules', '.bin', 'depcruise'), ['--config', '.dependency-cruiser.cjs', '--output-type', 'json', ...PACKAGES.map((p) => `packages/${p}/src`)], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const result = JSON.parse(run.stdout) as CruiseResult;

  it('covers every package directory, each a declared workspace', () => {
    const dirs = readdirSync(join(root, 'packages'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    expect(dirs.sort()).toEqual([...PACKAGES].sort());
    expect(PACKAGES).toEqual(expect.arrayContaining(['core', 'import-core', 'import-text', 'import-html', 'wordpress']));
  });

  it('reads every source file', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(50);
    expect(result.summary.totalCruised).toBeGreaterThanOrEqual(files.length);
    const cruised = new Set(result.modules.map((m) => m.source));
    expect(files.filter((f) => !cruised.has(f))).toEqual([]);
  });

  it('declares, in each package, every other package it imports', () => {
    for (const p of PACKAGES) {
      const manifest = JSON.parse(readFileSync(join(root, 'packages', p, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
      const imported = new Set(
        result.modules
          .filter((m) => m.source.startsWith(`packages/${p}/`))
          .flatMap((m) => m.dependencies.map((d) => /^packages\/([^/]+)\//.exec(d.resolved)?.[1]))
          .filter((q): q is string => q !== undefined && q !== p),
      );
      const declared = Object.keys(manifest.dependencies ?? {}).filter((d) => d.startsWith('@wordpress-to-gram/'));
      expect([...imported].map((q) => `@wordpress-to-gram/${q}`).sort(), p).toEqual(declared.sort());
    }
  });

  it('has no dependency against the direction of the packages', () => {
    expect(result.summary.violations.map((v) => `${v.rule.name}: ${v.from} -> ${v.to}`)).toEqual([]);
  });
});
