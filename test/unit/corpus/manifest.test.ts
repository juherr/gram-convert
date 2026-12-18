import { describe, expect, it } from 'vitest';

import { isManual, parseManifest, sha256 } from '../../../packages/wordpress/src/corpus/manifest.js';
import type { ManifestItem } from '../../../packages/wordpress/src/corpus/manifest.js';

const validManifest = () => ({
  version: 1,
  items: [
    {
      wpId: 4417,
      kind: 'recipe',
      fileSlug: 'galettes-panais-fenugrec',
      url: 'https://example.test/galettes-panais-fenugrec/',
      files: {
        'recipes/galettes-panais-fenugrec.gram': 'a1',
        'recipes/galettes-panais-fenugrec.review.json': 'b2',
      },
    },
  ],
  media: { 'recipes/images/panais-brule-831.jpg': 'c3' },
});

describe('sha256', () => {
  it('hashes a string as UTF-8, as its bytes would hash', () => {
    const text = 'Crème de yuzu épicée';
    expect(sha256(text)).toBe(sha256(new TextEncoder().encode(text)));
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('parseManifest', () => {
  it('returns a valid manifest as it is', () => {
    expect(parseManifest(validManifest())).toEqual(validManifest());
  });

  it.each<[string, (m: ReturnType<typeof validManifest>) => unknown]>([
    ['not an object', () => []],
    ['another version', (m) => ({ ...m, version: 2 })],
    ['items missing', (m) => ({ version: m.version, media: m.media })],
    ['media missing', (m) => ({ version: m.version, items: m.items })],
    ['a media hash that is not a string', (m) => ({ ...m, media: { 'pages/images/x.png': 7 } })],
    ['an item without wpId', (m) => ({ ...m, items: [{ ...m.items[0], wpId: undefined }] })],
    ['a wpId that is a string', (m) => ({ ...m, items: [{ ...m.items[0], wpId: '4417' }] })],
    ['an unknown kind', (m) => ({ ...m, items: [{ ...m.items[0], kind: 'gallery' }] })],
    ['a fileSlug that is a number', (m) => ({ ...m, items: [{ ...m.items[0], fileSlug: 12 }] })],
    ['an url that is null', (m) => ({ ...m, items: [{ ...m.items[0], url: null }] })],
    ['files as an array', (m) => ({ ...m, items: [{ ...m.items[0], files: ['a'] }] })],
    ['a file hash that is not a string', (m) => ({ ...m, items: [{ ...m.items[0], files: { 'a.md': false } }] })],
  ])('refuses %s, never returning an empty manifest', (_label, mutate) => {
    expect(() => parseManifest(mutate(validManifest()))).toThrow(/^manifest: /);
  });
});

describe('isManual', () => {
  const entry: ManifestItem = {
    wpId: 4417,
    kind: 'article',
    fileSlug: 'marche-tahini-nocturne',
    url: 'https://example.test/marche-tahini-nocturne/',
    files: { 'articles/marche-tahini-nocturne.md': 'h1' },
  };

  it('is false when every recorded file has its recorded hash on disk', () => {
    expect(isManual(entry, new Map([['articles/marche-tahini-nocturne.md', 'h1']]))).toBe(false);
  });

  it('is true when a recorded file differs on disk', () => {
    expect(isManual(entry, new Map([['articles/marche-tahini-nocturne.md', 'h9']]))).toBe(true);
  });

  it('is true when a recorded file is absent from disk', () => {
    expect(isManual(entry, new Map([['articles/marche-tahini-nocturne.md', null]]))).toBe(true);
  });

  it('refuses a map that does not cover a recorded file', () => {
    expect(() => isManual(entry, new Map())).toThrow(/articles\/marche-tahini-nocturne\.md/);
  });
});
