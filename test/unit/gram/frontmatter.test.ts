import { canonicalFrontmatterKeys } from '@gram-lang/kitchen';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { wordpressFrontmatter } from '../../../packages/wordpress/src/post-meta.js';
import type { ImageResolver } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { documentFrontmatter } from '../../../packages/import-core/src/frontmatter.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';

const featuredUrl = 'https://example.test/wp-content/uploads/2017/02/yuzu-confit-413.jpg';

const meta = (overrides: Partial<PostMeta> = {}): PostMeta => ({
  id: 6271,
  title: "Yuzu confit d'un soir de grêle",
  slug: 'yuzu-confit-soir-de-grele',
  link: 'https://example.test/yuzu-confit-soir-de-grele/',
  postDate: '2017-02-28 23:30:12',
  postDateGmt: '2017-02-28 22:30:12',
  modifiedDate: '2023-06-01 00:45:03',
  modifiedDateGmt: '2023-05-31 22:45:03',
  categories: [
    { slug: 'uncategorized', name: 'Sans rubrique du test' },
    { slug: 'agrumes-confits', name: 'Agrumes confits' },
  ],
  tags: [
    { slug: 'yuzu', name: 'Yuzu' },
    { slug: 'gingembre', name: 'Gingembre' },
  ],
  featuredImage: { url: featuredUrl, alt: 'Écorces de yuzu luisantes dans un bol bleu', attachmentId: 6280 },
  ...overrides,
});

const conventions = siteConventions(fr);
const remote: ImageResolver = () => null;
const local: ImageResolver = (url) => (url === featuredUrl ? 'images/yuzu-confit-413.jpg' : null);

const blockOf = (fm: string): string => {
  const block = /^---\n([\s\S]*?)\n---\n$/.exec(fm)?.[1];
  if (block === undefined) throw new Error('no frontmatter block');
  return block;
};
const keysOf = (fm: string) => blockOf(fm).split('\n').map((l) => l.slice(0, l.indexOf(':')));
const valuesOf = (fm: string) => parse(blockOf(fm)) as Record<string, unknown>;

describe('documentFrontmatter', () => {
  it('writes the keys in the order astro-gram reads them', () => {
    const fm = wordpressFrontmatter(meta(), conventions, local, { portions: '6', makes: '2 pots de 31 cl' });
    expect(keysOf(fm)).toEqual([
      'title',
      'slug',
      'date',
      'published',
      'lastUpdated',
      'updated',
      'category',
      'tags',
      'language',
      'portions',
      'makes',
      'source',
      'image',
      'image_alt',
    ]);
    expect(valuesOf(fm)).toStrictEqual({
      title: "Yuzu confit d'un soir de grêle",
      slug: 'yuzu-confit-soir-de-grele',
      date: '2017-02-28',
      published: '2017-02-28T22:30:12Z',
      lastUpdated: '2023-06-01',
      updated: '2023-05-31T22:45:03Z',
      category: 'Agrumes confits',
      tags: ['Yuzu', 'Gingembre'],
      language: 'fr',
      portions: 6,
      makes: '2 pots de 31 cl',
      source: ['https://example.test/yuzu-confit-soir-de-grele/'],
      image: 'images/yuzu-confit-413.jpg',
      image_alt: 'Écorces de yuzu luisantes dans un bol bleu',
    });
  });

  it('takes date and lastUpdated from the local dates, as YYYY-MM-DD', () => {
    const fm = wordpressFrontmatter(meta(), conventions, remote);
    // The GMT dates fall on the day before: the local ones are written.
    expect(fm).toContain('\ndate: 2017-02-28\n');
    expect(fm).toContain('\nlastUpdated: 2023-06-01\n');
  });

  it('takes published and updated from the GMT dates, as quoted UTC date-times', () => {
    const fm = wordpressFrontmatter(meta(), conventions, remote);
    expect(fm).toContain("\npublished: '2017-02-28T22:30:12Z'\n");
    expect(fm).toContain("\nupdated: '2023-05-31T22:45:03Z'\n");
  });

  it('falls back to the local day when a GMT date is the zero value', () => {
    const fm = wordpressFrontmatter(
      meta({ postDateGmt: '0000-00-00 00:00:00', modifiedDateGmt: '0000-00-00 00:00:00' }),
      conventions,
      remote,
    );
    expect(valuesOf(fm)).toMatchObject({ published: '2017-02-28', updated: '2023-06-01' });
  });

  it('writes no updated without a modification date', () => {
    const fm = wordpressFrontmatter(meta({ modifiedDate: '', modifiedDateGmt: '' }), conventions, remote);
    expect(valuesOf(fm)['published']).toBe('2017-02-28T22:30:12Z');
    expect(keysOf(fm)).not.toContain('updated');
    expect(keysOf(fm)).not.toContain('lastUpdated');
  });

  it('writes no yield without one', () => {
    const keys = keysOf(wordpressFrontmatter(meta(), conventions, remote));
    expect(keys).not.toContain('portions');
    expect(keys).not.toContain('makes');
  });

  it('keeps the remote URL of a featured image the resolver does not map', () => {
    expect(valuesOf(wordpressFrontmatter(meta(), conventions, remote))['image']).toBe(featuredUrl);
  });

  it('writes the image without image_alt when the source has no alt text', () => {
    const fm = wordpressFrontmatter(meta({ featuredImage: { url: featuredUrl, alt: null, attachmentId: 6280 } }), conventions, local);
    expect(valuesOf(fm)['image']).toBe('images/yuzu-confit-413.jpg');
    expect(keysOf(fm)).not.toContain('image_alt');
  });

  it("keeps an empty alt text as image_alt: ''", () => {
    const fm = wordpressFrontmatter(meta({ featuredImage: { url: featuredUrl, alt: '', attachmentId: 6280 } }), conventions, local);
    expect(fm).toContain("\nimage_alt: ''\n");
    expect(valuesOf(fm)['image_alt']).toBe('');
  });

  it('writes neither image nor image_alt without a featured image', () => {
    const keys = keysOf(wordpressFrontmatter(meta({ featuredImage: null }), conventions, local));
    expect(keys).not.toContain('image');
    expect(keys).not.toContain('image_alt');
  });

  it('writes none of the WordPress provenance keys', () => {
    const keys = keysOf(wordpressFrontmatter(meta(), conventions, local, { portions: '6' }));
    for (const gone of ['permalink', 'wp_id', 'wp_categories', 'wp_tags', 'featured_image']) {
      expect(keys).not.toContain(gone);
    }
  });

  it('leaves out every value the source does not have', () => {
    const fm = wordpressFrontmatter(
      meta({ categories: [{ slug: 'uncategorized', name: 'U' }], tags: [], postDate: '0000-00-00 00:00:00', postDateGmt: '0000-00-00 00:00:00', modifiedDate: '', modifiedDateGmt: '', link: '', featuredImage: null }),
      conventions,
      remote,
    );
    expect(keysOf(fm)).toEqual(['title', 'slug', 'language']);
  });

  it('never lets a malformed date reach the block unquoted', () => {
    const fm = wordpressFrontmatter(
      meta({ postDate: '2017-02-28x: 9\n---', postDateGmt: "2017-02-28 22:30:12'\n---", modifiedDate: 'mardi 7', modifiedDateGmt: 'mardi 7' }),
      conventions,
      remote,
    );
    for (const gone of ['date', 'published', 'lastUpdated', 'updated']) expect(keysOf(fm)).not.toContain(gone);
  });

  it('keeps the slug and the alt text on one quoted line', () => {
    const fm = wordpressFrontmatter(
      meta({ slug: 'yuzu\n---\nwp_id: 3', featuredImage: { url: featuredUrl, alt: "zeste\n---\nl'écorce", attachmentId: 6280 } }),
      conventions,
      remote,
    );
    expect(valuesOf(fm)).toMatchObject({ slug: 'yuzu --- wp_id: 3', image_alt: "zeste --- l'écorce" });
  });

  it('is accepted by the official toolchain without a warning', () => {
    const fm = wordpressFrontmatter(meta(), conventions, local, { portions: '6', makes: '2 pots de 31 cl' });
    const result = runToolchain(`${fm}\nConfisez les écorces.\n`);
    expect(result.parseError).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it('lets published and updated through the official toolchain without a warning, date-time or day', () => {
    for (const m of [meta(), meta({ postDateGmt: '0000-00-00 00:00:00', modifiedDateGmt: '0000-00-00 00:00:00' })]) {
      const fm = wordpressFrontmatter(m, conventions, local);
      expect(keysOf(fm)).toEqual(expect.arrayContaining(['published', 'updated']));
      const result = runToolchain(`${fm}\nConfisez les écorces.\n`);
      expect(result.parseError).toBeNull();
      expect(result.warnings).toEqual([]);
      expect(result.formatted).toBe(true);
    }
  });

  it('only writes keys Gram knows, apart from those astro-gram hides', () => {
    const fm = wordpressFrontmatter(meta(), conventions, local, { portions: '6', makes: '2 pots de 31 cl' });
    const known = new Set(canonicalFrontmatterKeys().map((d) => d.key));
    expect(keysOf(fm).filter((k) => !known.has(k))).toEqual(['slug', 'published', 'updated', 'image', 'image_alt']);
  });
});

describe('wordpressFrontmatter keeps the historical category rule', () => {
  it('writes a chosen category with an empty name as an empty string', () => {
    const fm = wordpressFrontmatter(meta({ categories: [{ slug: 'sans-nom', name: '' }] }), conventions, remote);
    expect(fm).toContain("\ncategory: ''\n");
  });

  it('writes no category when every category is ignored', () => {
    const fm = wordpressFrontmatter(meta({ categories: [{ slug: 'uncategorized', name: 'Sans rubrique' }] }), conventions, remote);
    expect(fm).not.toContain('category:');
  });
});

describe('documentFrontmatter extras of a structured source', () => {
  const extras = { description: "Fines et souples, d'un soir", cuisine: 'Française', author: ['Ana', 'Ben'], prep_time: '10 min', cook_time: '30 min', total_time: '1 h 40 min' };

  it('writes them quoted after the yield, before the source', () => {
    const fm = documentFrontmatter({ title: 'Crêpes', sourceUrl: 'https://example.test/crepes' }, 'fr', remote, { portions: '12' }, extras);

    expect(keysOf(fm)).toEqual(['title', 'language', 'portions', 'description', 'cuisine', 'author', 'prep_time', 'cook_time', 'total_time', 'source']);
    expect(valuesOf(fm)).toMatchObject(extras);
  });

  it('is accepted by the official toolchain without a warning; only the durations and cuisine are not Gram keys', () => {
    const fm = documentFrontmatter({ title: 'Crêpes' }, 'fr', remote, {}, extras);
    const result = runToolchain(`${fm}\nCuire.\n`);
    const known = new Set(canonicalFrontmatterKeys().map((d) => d.key));

    expect([result.parseError, result.warnings, result.formatted]).toEqual([null, [], true]);
    // The keys Schema.org export reads, as astro-gram does.
    expect(keysOf(fm).filter((k) => !known.has(k))).toEqual(['cuisine', 'prep_time', 'cook_time', 'total_time']);
  });
});
