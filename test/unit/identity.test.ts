import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { workspacePackages } from '../support/workspaces.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

interface Manifest {
  name?: string;
  bin?: Record<string, string>;
  repository?: { type?: string; url?: string; directory?: string };
  homepage?: string;
  bugs?: { url?: string };
}

const manifestOf = (dir: string): Manifest => JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as Manifest;

/** The repository's identity since its rename from wordpress-to-gram (#108). */
const REPOSITORY = 'https://github.com/juherr/gram-convert';

describe('repository identity', () => {
  it('names the root after the repository', () => {
    expect(manifestOf('.').name).toBe('gram-convert');
  });

  it('names every package @gram-convert/<directory> and points it at its directory of the repository', () => {
    for (const p of workspacePackages()) {
      const manifest = manifestOf(join('packages', p));
      expect(manifest.name, p).toBe(`@gram-convert/${p}`);
      expect(manifest.repository, p).toEqual({ type: 'git', url: `git+${REPOSITORY}.git`, directory: `packages/${p}` });
      expect(manifest.homepage, p).toBe(`${REPOSITORY}#readme`);
      expect(manifest.bugs, p).toEqual({ url: `${REPOSITORY}/issues` });
    }
  });

  it('keeps the wp2gram and gram-convert commands', () => {
    expect(manifestOf('packages/wordpress').bin).toEqual({ wp2gram: './dist/cli/main.js' });
    expect(manifestOf('packages/cli').bin).toEqual({ 'gram-convert': './dist/cli.js' });
  });

  it('keeps the old name only where it records history', () => {
    const files = ['README.md', 'CLAUDE.md', 'docs/vision.md', 'docs/research.md', 'docs/architecture.md', 'docs/roadmap.md'];
    for (const f of files) {
      const text = readFileSync(join(root, f), 'utf8');
      const current = text.split('\n').filter((l) => l.includes('wordpress-to-gram') && !/until 2026-12/.test(l));
      expect(current, f).toEqual([]);
    }
  });
});
