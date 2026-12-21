import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { releasePlan, type Manifest } from '../../scripts/release-rules.ts';
import { cleanBuild } from '../support/build.js';
import { repoRoot } from '../support/workspaces.js';

/**
 * The build side of the release workflow (#111) on every workspace package, all public since
 * #115: scripts/release-plan.ts's plan, then release-pack.ts, release-consumer.ts (tarball mode,
 * both executables included) and release-sbom.ts, run as release.yml runs them. The registry is
 * reached for the Gram packages.
 */
const PUBLISHED = [
  '@gram-convert/cli',
  '@gram-convert/core',
  '@gram-convert/export-schema-org',
  '@gram-convert/import-core',
  '@gram-convert/import-html',
  '@gram-convert/import-jsonld',
  '@gram-convert/import-text',
  '@gram-convert/wordpress',
];
const work = mkdtempSync(join(tmpdir(), 'gram-convert-release-'));
const out = join(work, 'packages');
const node = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, [join(repoRoot, 'scripts', script), ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 300_000 });

interface Tarballs {
  version: string;
  distTag: string;
  tarballs: { name: string; file: string; integrity: string }[];
}

beforeAll(async () => {
  const build = await cleanBuild();
  expect(build.status, build.output).toBe(0);
  const manifest = (dir: string) => JSON.parse(readFileSync(join(repoRoot, dir, 'package.json'), 'utf8')) as Manifest;
  const root = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as { workspaces: string[] };
  const plan = releasePlan(root.workspaces.map((dir) => ({ dir, manifest: manifest(dir) })), undefined);
  writeFileSync(join(work, 'plan.json'), JSON.stringify(plan));
  const pack = node('release-pack.ts', join(work, 'plan.json'), out);
  expect(pack.status, pack.stderr).toBe(0);
});

afterAll(() => rmSync(work, { recursive: true, force: true }));

describe('release build', () => {
  it('packs in dependency order, with checksums', () => {
    const tarballs = JSON.parse(readFileSync(join(out, 'tarballs.json'), 'utf8')) as Tarballs;
    const names = tarballs.tarballs.map((t) => t.name);
    expect([...names].sort()).toEqual(PUBLISHED);
    // Each package comes after the internal packages it depends on.
    const before = (a: string, b: string) => expect(names.indexOf(a), `${a} before ${b}`).toBeLessThan(names.indexOf(b));
    before('@gram-convert/core', '@gram-convert/import-core');
    before('@gram-convert/import-core', '@gram-convert/import-text');
    before('@gram-convert/import-text', '@gram-convert/import-html');
    before('@gram-convert/import-html', '@gram-convert/wordpress');
    before('@gram-convert/import-core', '@gram-convert/import-jsonld');
    before('@gram-convert/core', '@gram-convert/export-schema-org');
    before('@gram-convert/core', '@gram-convert/cli');
    const sums = readFileSync(join(out, 'SHA256SUMS'), 'utf8').trim().split('\n');
    expect(sums.map((l) => l.split('  ')[1])).toEqual(tarballs.tarballs.map((t) => t.file));
    for (const t of tarballs.tarballs) expect(t.integrity).toMatch(/^sha512-/);
  });

  it('publishes manifests without the source condition, with the license', () => {
    const tarballs = JSON.parse(readFileSync(join(out, 'tarballs.json'), 'utf8')) as Tarballs;
    for (const { file } of tarballs.tarballs) {
      const list = spawnSync('tar', ['tzf', join(out, file)], { encoding: 'utf8' });
      expect(list.stdout.split('\n')).toEqual(expect.arrayContaining(['package/package.json', 'package/LICENSE', 'package/dist/index.js']));
      const manifest = spawnSync('tar', ['xzf', join(out, file), '-O', 'package/package.json'], { encoding: 'utf8' }).stdout;
      expect(manifest).not.toContain('"source"');
      expect(JSON.parse(manifest)).toMatchObject({ license: 'GPL-3.0-or-later' });
    }
  });

  it('installs the tarballs in a fresh consumer, imports them under plain Node and runs both executables', () => {
    const run = node('release-consumer.ts', out);
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain('gram-convert export schema-org (@gram-convert/export-schema-org): exported');
    expect(run.stdout).toContain('gram-convert import html (@gram-convert/import-html): converted');
    expect(run.stdout).toContain('gram-convert import jsonld (@gram-convert/import-jsonld): converted');
    expect(run.stdout).toContain('gram-convert alone (no adapter installed): exit 3, adapter-missing');
    expect(run.stdout).toMatch(/wp2gram migrate: [1-9]\d* recipes/);
    expect(run.stdout).toContain('consumer check passed');
  });

  it('writes a CycloneDX SBOM of what a consumer installs, with npm URLs only', () => {
    const run = node('release-sbom.ts', out, join(out, 'sbom.cdx.json'));
    expect(run.status, run.stderr).toBe(0);
    const bom = JSON.parse(readFileSync(join(out, 'sbom.cdx.json'), 'utf8')) as { bomFormat: string; metadata: { component: { name: string } }; components: { name: string }[] };
    expect(bom.bomFormat).toBe('CycloneDX');
    expect(bom.metadata.component.name).toBe('gram-convert');
    expect(bom.components.map((c) => c.name)).toEqual(expect.arrayContaining([...PUBLISHED, '@gram-lang/kitchen', 'parse5']));
    expect(JSON.stringify(bom)).not.toMatch(/file:/);
  });
});
