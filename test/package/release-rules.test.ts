// In the package project although pure: it names files under dist/, which test/unit may not.

import { describe, expect, it } from 'vitest';

import { publishDecision, publishedManifest, releaseNotes, releasePlan, unexpectedFiles, type Manifest } from '../../scripts/release-rules.ts';

const pkg = (name: string, deps: Record<string, string> = {}, extra: Partial<Manifest> = {}) => ({
  dir: `packages/${name}`,
  manifest: { name: `@gram-convert/${name}`, version: '0.1.0', dependencies: deps, ...extra } as Manifest,
});

describe('releasePlan', () => {
  it('orders the publishable packages after their internal dependencies', () => {
    const plan = releasePlan(
      [pkg('export-schema-org', { '@gram-convert/core': '0.1.0', '@gram-lang/kitchen': '^1.7.1' }), pkg('core'), pkg('wordpress', {}, { private: true })],
      'v0.1.0',
    );
    expect(plan).toEqual({
      version: '0.1.0',
      distTag: 'latest',
      packages: [
        { dir: 'packages/core', name: '@gram-convert/core', version: '0.1.0' },
        { dir: 'packages/export-schema-org', name: '@gram-convert/export-schema-org', version: '0.1.0' },
      ],
    });
  });

  it('tags a pre-release next', () => {
    const w = [{ dir: 'packages/core', manifest: { name: '@gram-convert/core', version: '0.1.0-next.0' } }];
    expect(releasePlan(w, 'v0.1.0-next.0').distTag).toBe('next');
  });

  it('refuses a tag that is not v<version>', () => {
    expect(() => releasePlan([pkg('core')], 'v0.2.0')).toThrow('tag v0.2.0 does not match');
    expect(() => releasePlan([pkg('core')], '0.1.0')).toThrow('expected v0.1.0');
  });

  it('plans without a tag (a dry run from a branch)', () => {
    expect(releasePlan([pkg('core')], undefined).packages).toHaveLength(1);
  });

  it('refuses packages that do not share one version', () => {
    expect(() => releasePlan([pkg('core'), { ...pkg('cli'), manifest: { name: '@gram-convert/cli', version: '0.2.0' } }], undefined)).toThrow('one version');
  });

  it('refuses a published package that needs a private one, unless npm already has it', () => {
    const w = [pkg('core', {}, { private: true }), pkg('export-schema-org', { '@gram-convert/core': '0.1.0' })];
    expect(() => releasePlan(w, 'v0.1.0')).toThrow('@gram-convert/core, which is private');
    expect(releasePlan(w, 'v0.1.0', ['@gram-convert/core']).packages.map((p) => p.name)).toEqual(['@gram-convert/export-schema-org']);
  });

  it('refuses an internal dependency on another version', () => {
    expect(() => releasePlan([pkg('core'), pkg('cli', { '@gram-convert/core': '^0.1.0' })], undefined)).toThrow('not on the shared version');
  });

  it('refuses a release where every package is private', () => {
    expect(() => releasePlan([pkg('core', {}, { private: true })], undefined)).toThrow('nothing to publish');
  });

  it('refuses a cycle', () => {
    expect(() => releasePlan([pkg('a', { '@gram-convert/b': '0.1.0' }), pkg('b', { '@gram-convert/a': '0.1.0' })], undefined)).toThrow('dependency cycle');
  });
});

describe('publishedManifest', () => {
  it('drops the source condition, which points into src/', () => {
    const manifest: Manifest = {
      name: '@gram-convert/core',
      version: '0.1.0',
      exports: { '.': { source: './src/index.ts', types: './dist/index.d.ts', default: './dist/index.js' } },
    };
    expect(publishedManifest(manifest).exports).toEqual({ '.': { types: './dist/index.d.ts', default: './dist/index.js' } });
    expect(manifest.exports?.['.']).toHaveProperty('source');
  });

  it('refuses an export left empty', () => {
    expect(() => publishedManifest({ name: 'x', version: '1.0.0', exports: { '.': { source: './src/index.ts' } } })).toThrow('only a source condition');
  });
});

describe('unexpectedFiles', () => {
  it('allows the manifest, the license and the built output only', () => {
    expect(unexpectedFiles(['package.json', 'LICENSE', 'dist/index.js', 'dist/index.d.ts', 'dist/a/b.js'])).toEqual([]);
    expect(unexpectedFiles(['src/index.ts', 'dist/index.js.map', 'tsconfig.tsbuildinfo'])).toEqual(['src/index.ts', 'dist/index.js.map', 'tsconfig.tsbuildinfo']);
  });
});

describe('publishDecision', () => {
  it('publishes what npm lacks, skips what it has from this build, and stops on another tarball', () => {
    expect(publishDecision('sha512-a', undefined)).toBe('publish');
    expect(publishDecision('sha512-a', '')).toBe('publish');
    expect(publishDecision('sha512-a', 'sha512-a')).toBe('skip');
    expect(publishDecision('sha512-a', 'sha512-b')).toBe('conflict');
  });
});

describe('releaseNotes', () => {
  const changelog = '# @gram-convert/core\n\n## 0.2.0\n\n### Minor Changes\n\n- abc: New thing\n\n## 0.1.0\n\n- First\n';
  it('reads the section of the version', () => {
    expect(releaseNotes(changelog, '0.2.0')).toBe('### Minor Changes\n\n- abc: New thing\n');
    expect(releaseNotes(changelog, '0.1.0')).toBe('- First\n');
  });
  it('refuses a missing or empty section', () => {
    expect(() => releaseNotes(changelog, '0.3.0')).toThrow('no "## 0.3.0" section');
    expect(() => releaseNotes('## 0.1.0\n\n## 0.0.9\n- x\n', '0.1.0')).toThrow('is empty');
  });
});
