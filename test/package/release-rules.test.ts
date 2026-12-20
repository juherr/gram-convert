// In the package project although pure: it names files under dist/, which test/unit may not.

import { describe, expect, it } from 'vitest';

import { decide, lookupVersion, packageUrl } from '../../scripts/release-registry.ts';
import { publishDecision, publishedManifest, registryState, releaseNotes, releasePlan, retryable, unexpectedFiles, type Manifest } from '../../scripts/release-rules.ts';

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

describe('registryState', () => {
  const doc = (versions: Record<string, unknown>) => ({ status: 200, body: JSON.stringify({ name: '@gram-convert/core', versions }) });
  it('is absent only on npm\'s own 404 or a document without the version', () => {
    expect(registryState('0.1.0', { status: 404, body: '{"error":"Not found"}' })).toEqual({ kind: 'absent' });
    expect(registryState('0.1.0', doc({ '0.0.9': { dist: { integrity: 'sha512-x' } } }))).toEqual({ kind: 'absent' });
  });
  it('reads the integrity of a published version', () => {
    expect(registryState('0.1.0', doc({ '0.1.0': { dist: { integrity: 'sha512-a' } } }))).toEqual({ kind: 'published', integrity: 'sha512-a' });
  });
  it('is unknown on a network error, an error status or an unreadable answer', () => {
    for (const response of [
      { error: 'getaddrinfo ENOTFOUND registry.npmjs.org' },
      { status: 401, body: '{"error":"Unauthorized"}' },
      { status: 403, body: '{"error":"Forbidden"}' },
      { status: 429, body: '' },
      { status: 500, body: '{}' },
      { status: 503, body: '<html>Service Unavailable</html>' },
      { status: 404, body: '<html>Not Found</html>' },
      { status: 404, body: '{}' },
      { status: 200, body: 'not json' },
      { status: 200, body: '{"name":"x"}' },
      doc({ '0.1.0': { dist: {} } }),
    ]) {
      expect(registryState('0.1.0', response), JSON.stringify(response)).toMatchObject({ kind: 'unknown' });
    }
  });
  it('retries network errors, 429 and 5xx only', () => {
    expect([{ error: 'reset' }, { status: 429, body: '' }, { status: 502, body: '' }].every(retryable)).toBe(true);
    expect([{ status: 200, body: '' }, { status: 404, body: '' }, { status: 401, body: '' }, { status: 403, body: '' }].some(retryable)).toBe(false);
  });
});

describe('publishDecision', () => {
  it('publishes what npm lacks, skips what it has from this build, stops on another tarball or an unknown state', () => {
    expect(publishDecision('sha512-a', { kind: 'absent' })).toBe('publish');
    expect(publishDecision('sha512-a', { kind: 'published', integrity: 'sha512-a' })).toBe('skip');
    expect(publishDecision('sha512-a', { kind: 'published', integrity: 'sha512-b' })).toBe('conflict');
    expect(publishDecision('sha512-a', { kind: 'unknown', reason: 'HTTP 503' })).toBe('unknown');
  });
});

describe('lookupVersion (release-registry.ts)', () => {
  const answer = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  const fake = (...answers: (Response | Error)[]) => {
    const urls: string[] = [];
    const fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      const next = answers.shift();
      if (next === undefined) throw new Error('no more answers');
      if (next instanceof Error) throw next;
      return next;
    }) as typeof globalThis.fetch;
    return { fetch, urls, sleep: async () => {} };
  };

  it('asks the package document of the scoped name', async () => {
    const f = fake(answer(404, { error: 'Not found' }));
    expect(await lookupVersion('@gram-convert/core', '0.1.0', f)).toEqual({ kind: 'absent' });
    expect(f.urls).toEqual(['https://registry.npmjs.org/@gram-convert%2fcore']);
    expect(packageUrl('https://npm.example/r', '@a/b')).toBe('https://npm.example/r/@a%2fb');
  });
  it('is unknown after a network error on every try, and tries again before giving up', async () => {
    const f = fake(new TypeError('fetch failed'), new TypeError('fetch failed'), new TypeError('fetch failed'));
    expect(await lookupVersion('@gram-convert/core', '0.1.0', f)).toEqual({ kind: 'unknown', reason: 'network error: fetch failed' });
    expect(f.urls).toHaveLength(3);
  });
  it('takes the answer that follows a transient error', async () => {
    const f = fake(answer(503, ''), answer(200, { versions: { '0.1.0': { dist: { integrity: 'sha512-a' } } } }));
    expect(await lookupVersion('@gram-convert/core', '0.1.0', f)).toEqual({ kind: 'published', integrity: 'sha512-a' });
  });
  it('does not retry an authorisation error', async () => {
    const f = fake(answer(403, { error: 'Forbidden' }));
    expect(await lookupVersion('@gram-convert/core', '0.1.0', f)).toEqual({ kind: 'unknown', reason: 'HTTP 403' });
    expect(f.urls).toHaveLength(1);
  });

  it('turns each state into the step\'s line or the error that stops the release', () => {
    expect(decide('@gram-convert/core', '0.1.0', 'sha512-a', { kind: 'absent' })).toEqual({ ok: true, decision: 'publish' });
    expect(decide('@gram-convert/core', '0.1.0', 'sha512-a', { kind: 'published', integrity: 'sha512-a' })).toEqual({ ok: true, decision: 'skip' });
    expect(decide('@gram-convert/core', '0.1.0', 'sha512-a', { kind: 'published', integrity: 'sha512-b' })).toMatchObject({ ok: false, error: expect.stringContaining('sha512-b') });
    expect(decide('@gram-convert/core', '0.1.0', 'sha512-a', { kind: 'unknown', reason: 'HTTP 429' })).toMatchObject({ ok: false, error: expect.stringContaining('HTTP 429') });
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
