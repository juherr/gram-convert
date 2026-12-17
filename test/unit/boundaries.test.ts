import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Every `.ts` file under `src/`, as dependency-cruiser names it (POSIX, from the root). */
function sourceFiles(dir = join(root, 'src')): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(join(dir, e.name)) : e.name.endsWith('.ts') ? [relative(root, join(dir, e.name)).split('\\').join('/')] : [],
  );
}

interface CruiseResult {
  modules: { source: string }[];
  summary: { totalCruised: number; violations: { rule: { name: string }; from: string; to: string }[] };
}

/**
 * The package boundaries of ADR-0001, checked by dependency-cruiser (`.dependency-cruiser.cjs`).
 * Its default TypeScript parser reads nothing under TypeScript 7.0 and still reports success, so
 * the cruise must also have read every source file.
 */
describe('package boundaries', () => {
  const run = spawnSync(join(root, 'node_modules', '.bin', 'depcruise'), ['--config', '.dependency-cruiser.cjs', '--output-type', 'json', 'src'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const result = JSON.parse(run.stdout) as CruiseResult;

  it('reads every source file', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(50);
    expect(result.summary.totalCruised).toBeGreaterThanOrEqual(files.length);
    const cruised = new Set(result.modules.map((m) => m.source));
    expect(files.filter((f) => !cruised.has(f))).toEqual([]);
  });

  it('has no dependency against the direction of the packages', () => {
    expect(result.summary.violations.map((v) => `${v.rule.name}: ${v.from} -> ${v.to}`)).toEqual([]);
  });
});
