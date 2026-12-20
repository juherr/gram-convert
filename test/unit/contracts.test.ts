import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { workspacePackages } from '../support/workspaces.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

interface Manifest {
  name: string;
  version: string;
  license?: string;
  engines?: Record<string, string>;
  exports?: Record<string, unknown>;
  dependencies?: Record<string, string>;
}

const PACKAGES = workspacePackages();
const manifestOf = (dir: string): Manifest => JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as Manifest;
const sha256 = (file: string) => createHash('sha256').update(readFileSync(join(root, file))).digest('hex');

/** The GNU GPL version 3 text as the FSF publishes it (https://www.gnu.org/licenses/gpl-3.0.txt). */
const GPL_3_SHA256 = '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986';

/** The lowest Gram release the packages support: astro-gram's floor, so both share one Gram (ADR-0002). */
const GRAM_RANGE = '^1.7.1';

describe('public package contracts (ADR-0002)', () => {
  it('licenses every package GPL-3.0-or-later and ships the license text in it', () => {
    expect(sha256('LICENSE')).toBe(GPL_3_SHA256);
    expect(manifestOf('.').license).toBe('GPL-3.0-or-later');
    for (const p of PACKAGES) {
      expect(manifestOf(join('packages', p)).license, p).toBe('GPL-3.0-or-later');
      expect(sha256(join('packages', p, 'LICENSE')), p).toBe(GPL_3_SHA256);
    }
  });

  it('gives every package one shared version and depends on the others at exactly that version', () => {
    const version = manifestOf(join('packages', PACKAGES[0]!)).version;
    for (const p of PACKAGES) {
      const manifest = manifestOf(join('packages', p));
      expect(manifest.version, p).toBe(version);
      for (const [dep, range] of Object.entries(manifest.dependencies ?? {})) {
        if (dep.startsWith('@gram-convert/')) expect(range, `${p} -> ${dep}`).toBe(version);
      }
    }
  });

  it('depends on Gram at the shared floor and on everything else by a caret range', () => {
    for (const p of PACKAGES) {
      for (const [dep, range] of Object.entries(manifestOf(join('packages', p)).dependencies ?? {})) {
        if (dep.startsWith('@gram-convert/')) continue;
        if (dep.startsWith('@gram-lang/')) expect(range, `${p} -> ${dep}`).toBe(GRAM_RANGE);
        else expect(range, `${p} -> ${dep}`).toMatch(/^\^\d+\.\d+\.\d+$/);
      }
    }
  });

  it('supports the same Node releases everywhere', () => {
    const engines = manifestOf('.').engines;
    expect(engines).toEqual({ node: '>=22.23.4' });
    for (const p of PACKAGES) expect(manifestOf(join('packages', p)).engines, p).toEqual(engines);
  });

  it('exposes only the package entry point', () => {
    for (const p of PACKAGES) expect(Object.keys(manifestOf(join('packages', p)).exports ?? {}), p).toEqual(['.']);
  });

  it('releases every package in one fixed Changesets group', () => {
    const config = JSON.parse(readFileSync(join(root, '.changeset/config.json'), 'utf8')) as { fixed: string[][]; access: string };
    expect(config.access).toBe('public');
    expect(config.fixed).toEqual([PACKAGES.map((p) => manifestOf(join('packages', p)).name)]);
  });

  it('keeps each public API as recorded (a change here needs a changeset)', async () => {
    const api: Record<string, string[]> = {};
    for (const p of PACKAGES) {
      const module = (await import(manifestOf(join('packages', p)).name)) as Record<string, unknown>;
      api[p] = Object.keys(module)
        .sort()
        .map((k) => `${k}: ${typeof module[k]}`);
    }
    expect(api).toMatchSnapshot();
  });
});
