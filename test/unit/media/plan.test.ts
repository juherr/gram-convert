import { describe, expect, it } from 'vitest';

import {
  draftSlug,
  mediaFileName,
  originalUploadUrl,
  planMedia,
  uploadsPrefix,
  type MediaPlanOptions,
  type MediaSource,
} from '../../../packages/wordpress/src/media/plan.js';

const rootSite: MediaPlanOptions = {
  siteHosts: ['example.test', 'www.example.test'],
  baseUrl: 'https://example.test/',
  imagePath: (source, fileName) => `${source.kind}/${source.slug}/images/${fileName}`,
};

const subdirSite: MediaPlanOptions = { ...rootSite, baseUrl: 'https://example.test/blog/' };

const source = (overrides: Partial<MediaSource> = {}): MediaSource => ({
  slug: 'lemon-tart',
  kind: 'recipes',
  html: '',
  featured: null,
  ...overrides,
});

describe('uploadsPrefix', () => {
  it('is /wp-content/uploads/ for a root install', () => {
    expect(uploadsPrefix('https://example.test/')).toBe('/wp-content/uploads/');
    expect(uploadsPrefix('https://example.test')).toBe('/wp-content/uploads/');
  });

  it('follows the path of a subdirectory install', () => {
    expect(uploadsPrefix('https://example.test/blog/')).toBe('/blog/wp-content/uploads/');
    expect(uploadsPrefix('https://example.test/blog')).toBe('/blog/wp-content/uploads/');
  });
});

describe('originalUploadUrl', () => {
  it('returns the original size of an upload of the site', () => {
    expect(originalUploadUrl('https://www.example.test/wp-content/uploads/2024/01/tart-300x200.jpg', rootSite)).toBe(
      'https://example.test/wp-content/uploads/2024/01/tart.jpg',
    );
  });

  it('canonicalises the scheme and host from the base URL', () => {
    expect(originalUploadUrl('http://www.example.test/wp-content/uploads/a.png', rootSite)).toBe(
      'https://example.test/wp-content/uploads/a.png',
    );
  });

  it('accepts uploads under the subdirectory of the install', () => {
    expect(originalUploadUrl('https://example.test/blog/wp-content/uploads/2024/01/a-1024x768.webp', subdirSite)).toBe(
      'https://example.test/blog/wp-content/uploads/2024/01/a.webp',
    );
    expect(originalUploadUrl('https://example.test/wp-content/uploads/2024/01/a.webp', subdirSite)).toBeNull();
  });

  it('keeps non-ASCII names, normalised to NFC', () => {
    expect(originalUploadUrl('https://example.test/wp-content/uploads/crème.jpg', rootSite)).toBe(
      'https://example.test/wp-content/uploads/cr%C3%A8me.jpg',
    );
  });

  it.each([
    ['an off-site host', 'https://cdn.example.test/wp-content/uploads/a.jpg'],
    ['a path outside uploads', 'https://example.test/images/a.jpg'],
    ['a non-image file', 'https://example.test/wp-content/uploads/a.pdf'],
    ['a dot segment', 'https://example.test/wp-content/uploads/%2E%2E/a.jpg'],
    ['a malformed escape', 'https://example.test/wp-content/uploads/%E0%A4%A.jpg'],
    ['not a URL', 'not a url'],
    ['an encoded query separator', 'https://example.test/wp-content/uploads/x.php%3F.jpg'],
    ['an encoded fragment separator', 'https://example.test/wp-content/uploads/x.php%23.jpg'],
    ['an encoded slash', 'https://example.test/wp-content/uploads/2024%2F01%2Fa.jpg'],
    ['an encoded backslash', 'https://example.test/wp-content/uploads/a%5C..%5Cb.jpg'],
    ['an encoded control character', 'https://example.test/wp-content/uploads/a%0A.jpg'],
    ['a double-encoded escape', 'https://example.test/wp-content/uploads/a%253F.jpg'],
  ])('rejects %s', (_label, raw) => {
    expect(originalUploadUrl(raw, rootSite)).toBeNull();
  });

  it('keeps names with encoded spaces', () => {
    expect(originalUploadUrl('https://example.test/wp-content/uploads/cr%C3%A8me%20br%C3%BBl%C3%A9e.jpg', rootSite)).toBe(
      'https://example.test/wp-content/uploads/cr%C3%A8me%20br%C3%BBl%C3%A9e.jpg',
    );
  });
});

describe('mediaFileName', () => {
  it('is a lowercase ASCII basename with its extension', () => {
    expect(mediaFileName('https://example.test/wp-content/uploads/Cr%C3%A8me%20Br%C3%BBl%C3%A9e.JPG')).toBe(
      'creme-brulee.jpg',
    );
  });

  it('falls back to "image" when nothing of the name is left', () => {
    expect(mediaFileName('https://example.test/wp-content/uploads/%E2%98%85.png')).toBe('image.png');
  });

  it.each([
    ['a non-image extension', 'https://example.test/wp-content/uploads/a.php'],
    ['no extension', 'https://example.test/wp-content/uploads/a'],
  ])('throws on %s, which originalUploadUrl never returns', (_label, url) => {
    expect(() => mediaFileName(url)).toThrow(/Not an image/);
  });
});

describe('draftSlug', () => {
  it('derives a slug from the title', () => {
    expect(draftSlug('Crème brûlée', new Set())).toBe('creme-brulee');
  });

  it('falls back to "untitled" when the title gives nothing', () => {
    expect(draftSlug('', new Set())).toBe('untitled');
    expect(draftSlug('★', new Set())).toBe('untitled');
  });

  it('is unique among the slugs already taken', () => {
    expect(draftSlug('', new Set(['untitled', 'untitled-2']))).toBe('untitled-3');
  });
});

describe('planMedia', () => {
  it('plans the uploads of a root install at the path chosen by the caller', () => {
    const html =
      '<p><img src="https://example.test/wp-content/uploads/2024/01/tart-300x200.jpg"></p>' +
      '<a href="https://example.test/wp-content/uploads/2024/01/tart.jpg">full size</a>';
    expect(planMedia([source({ html })], rootSite)).toEqual({
      downloads: [
        {
          slug: 'lemon-tart',
          url: 'https://example.test/wp-content/uploads/2024/01/tart.jpg',
          path: 'recipes/lemon-tart/images/tart.jpg',
        },
      ],
      skipped: [],
    });
  });

  it('plans the uploads of a subdirectory install', () => {
    const html = '<img src="https://example.test/blog/wp-content/uploads/2024/01/soup.png">';
    expect(planMedia([source({ slug: 'soup', kind: 'pages', html })], subdirSite).downloads).toEqual([
      {
        slug: 'soup',
        url: 'https://example.test/blog/wp-content/uploads/2024/01/soup.png',
        path: 'pages/soup/images/soup.png',
      },
    ]);
  });

  it('reports off-site images as skipped, once, and ignores off-site links', () => {
    const html =
      '<img src="https://cdn.example.test/a.jpg"><img src="https://cdn.example.test/a.jpg">' +
      '<a href="https://other.example.test/page">elsewhere</a>';
    expect(planMedia([source({ html })], rootSite)).toEqual({
      downloads: [],
      skipped: [{ slug: 'lemon-tart', url: 'https://cdn.example.test/a.jpg', reason: 'not an upload of the site' }],
    });
  });

  it('includes the featured image', () => {
    const plan = planMedia([source({ featured: 'https://example.test/wp-content/uploads/2024/01/cover.jpg' })], rootSite);
    expect(plan.downloads.map((d) => d.path)).toEqual(['recipes/lemon-tart/images/cover.jpg']);
  });

  it('suffixes distinct uploads that share a file name', () => {
    const html =
      '<img src="https://example.test/wp-content/uploads/2024/01/tart.jpg">' +
      '<img src="https://example.test/wp-content/uploads/2024/02/tart.jpg">';
    expect(planMedia([source({ html })], rootSite).downloads.map((d) => d.path)).toEqual([
      'recipes/lemon-tart/images/tart.jpg',
      'recipes/lemon-tart/images/tart-2.jpg',
    ]);
  });

  it('keeps file names unique across the sources of one plan when they share an images directory', () => {
    const shared: MediaPlanOptions = { ...rootSite, imagePath: (s, name) => `${s.kind}/images/${name}` };
    const first = 'https://example.test/wp-content/uploads/2018/09/sumac-grille.jpg';
    const second = 'https://example.test/wp-content/uploads/2019/04/sumac-grille.jpg';
    const third = 'https://example.test/wp-content/uploads/2020/12/sumac-grille.jpg';
    const plan = planMedia(
      [
        source({ slug: 'fenugrec-a', html: `<img src="${first}"><img src="${second}">` }),
        source({ slug: 'fenugrec-b', html: `<img src="${second}"><img src="${third}">` }),
      ],
      shared,
    );
    expect(plan.downloads).toEqual([
      { slug: 'fenugrec-a', url: first, path: 'recipes/images/sumac-grille.jpg' },
      { slug: 'fenugrec-a', url: second, path: 'recipes/images/sumac-grille-2.jpg' },
      { slug: 'fenugrec-b', url: second, path: 'recipes/images/sumac-grille-2.jpg' },
      { slug: 'fenugrec-b', url: third, path: 'recipes/images/sumac-grille-3.jpg' },
    ]);
  });

  it('does not suffix the same file name across sources with their own images directory', () => {
    const url = (month: string) => `https://example.test/wp-content/uploads/2017/${month}/yuzu-panais.png`;
    const plan = planMedia(
      [source({ slug: 'tahini-a', featured: url('03') }), source({ slug: 'tahini-b', featured: url('08') })],
      rootSite,
    );
    expect(plan.downloads.map((d) => d.path)).toEqual([
      'recipes/tahini-a/images/yuzu-panais.png',
      'recipes/tahini-b/images/yuzu-panais.png',
    ]);
  });

  it('rejects an unsafe slug before building any path', () => {
    expect(() => planMedia([source({ slug: '../etc' })], rootSite)).toThrow(/Unsafe/);
  });
});
