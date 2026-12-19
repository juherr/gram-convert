import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { markdownLine } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import type { Line } from '../../../packages/import-html/src/lines.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { wordpressDraft } from '../../../packages/wordpress/src/post-meta.js';

const line = (overrides: Partial<Line>): Line => ({ text: '', marks: [], links: [], images: [], paragraph: 0, listItem: false, ...overrides });

describe('markdownLine keeps source text literal', () => {
  it('escapes Markdown link syntax written as plain text', () => {
    const md = markdownLine(line({ text: 'lisez [la suite](javascript:void(77)) avec *soin*' }));
    expect(md).toBe('lisez \\[la suite\\]\\(javascript:void\\(77\\)\\) avec \\*soin\\*');
  });

  it('escapes the Markdown metacharacters of the text', () => {
    expect(markdownLine(line({ text: 'a\\b _c_ `d` !e' }))).toBe('a\\\\b \\_c\\_ \\`d\\` \\!e');
  });

  it('escapes the label of a real link and still wraps it', () => {
    const links = [{ href: 'https://example.test/tahini-9/', text: '[tahini]' }];
    expect(markdownLine(line({ text: 'voyez [tahini] ici', links }))).toBe('voyez [\\[tahini\\]](https://example.test/tahini-9/) ici');
  });

  it('keeps no link whose target is not absolute http(s)', () => {
    const links = [
      { href: '/relatif/panais', text: 'relatif' },
      { href: 'vbscript:msgbox(3)', text: 'script' },
      { href: 'https://example.test/a b', text: 'espace' },
    ];
    expect(markdownLine(line({ text: 'relatif script espace', links }))).toBe('relatif script espace');
  });

  it('escapes the alt text of an image and strips its newlines', () => {
    const images = [{ src: 'https://example.test/i-31.jpg', alt: 'yuzu](javascript:void(5))\n![bis', href: null }];
    expect(markdownLine(line({ images }))).toBe('![yuzu\\]\\(javascript:void\\(5\\)\\) \\!\\[bis](https://example.test/i-31.jpg)');
  });
});

const meta = (overrides: Partial<PostMeta>): PostMeta => ({
  id: 8803,
  title: 'Panais rôtis au fenugrec',
  slug: 'panais-rotis-au-fenugrec',
  link: 'https://example.test/panais-rotis-au-fenugrec/',
  postDate: '2019-11-23 07:13:52',
  postDateGmt: '2019-11-23 06:13:52',
  modifiedDate: '2019-11-24 22:08:30',
  modifiedDateGmt: '2019-11-24 21:08:30',
  categories: [{ slug: 'legumes-racines', name: 'Légumes racines' }],
  tags: [{ slug: 'fenugrec', name: 'Fenugrec' }],
  featuredImage: null,
  ...overrides,
});

const html = '<strong>Ingrédients (pour 3 bocaux de 17 cl) :</strong>\n- 3 panais\nRâpez les panais.\n';

const frontmatterOf = (gram: string): Record<string, unknown> => {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(gram)?.[1];
  if (block === undefined) throw new Error('no frontmatter block');
  return parse(block) as Record<string, unknown>;
};

describe('generateDraft frontmatter values', () => {
  it.each([
    ['a newline closing the block', 'Panais\n---\nwp_id: 666', 'Panais --- wp_id: 666'],
    ['a blank line', 'Panais\n\nwp_id: 7', 'Panais wp_id: 7'],
    ['a control character', 'Panais\u0007 sonores', 'Panais sonores'],
    ['a line separator', 'Panais\u2028fondants', 'Panais fondants'],
    ['a carriage return and a tab', 'Panais\r\n\tconfits', 'Panais confits'],
  ])('normalise %s in a value into one space', (_label, title, expected) => {
    const { gram } = wordpressDraft(
      htmlToLines(html),
      meta({
        title,
        slug: `panais-${title}`,
        categories: [{ slug: 'x', name: `Racines\n${title}` }],
        tags: [{ slug: 't', name: `T\n${title}` }],
        featuredImage: { url: 'https://example.test/wp-content/uploads/p-19.jpg', alt: `Bocal\n${title}`, attachmentId: 8810 },
      }),
      {
        conventions: siteConventions(fr),
        resolveImage: () => null,
      },
    );
    expect(frontmatterOf(gram)).toMatchObject({
      title: expected,
      slug: `panais-${expected}`,
      category: `Racines ${expected}`,
      tags: [`T ${expected}`],
      makes: '3 bocaux de 17 cl',
      image_alt: `Bocal ${expected}`,
    });
    expect(frontmatterOf(gram)).not.toHaveProperty('wp_id');
    expect(runToolchain(gram).compiled?.meta['title']).toBe(expected);
  });

  it('writes a plain post as YAML that parses back to its values', () => {
    const { gram } = wordpressDraft(htmlToLines(html), meta({ title: "L'hiver des panais" }), { conventions: siteConventions(fr), resolveImage: () => null });
    expect(frontmatterOf(gram)).toStrictEqual({
      title: "L'hiver des panais",
      slug: 'panais-rotis-au-fenugrec',
      date: '2019-11-23',
      published: '2019-11-23T06:13:52Z',
      lastUpdated: '2019-11-24',
      updated: '2019-11-24T21:08:30Z',
      category: 'Légumes racines',
      tags: ['Fenugrec'],
      language: 'fr',
      makes: '3 bocaux de 17 cl',
      source: ['https://example.test/panais-rotis-au-fenugrec/'],
    });
  });
});

describe('markdownLine writes a rewritten link target only in a safe shape', () => {
  const linked = (href: string) => line({ text: 'lien', links: [{ href, text: 'lien' }] });

  it('writes a corpus path or an http(s) URL from the link resolver', () => {
    for (const target of ['../recipes/tarte.gram', 'tarte.gram', '../articles/marche.md#etal', 'mes%20recettes/x.md#a%29']) {
      expect(markdownLine(linked('/x/'), () => null, () => target)).toBe(`[lien](${target})`);
      expect(markdownLine(linked('https://blog.example.test/x/'), () => null, () => target)).toBe(`[lien](${target})`);
    }
  });

  it('writes no link when the resolver returns a target that could break out of it or carries a scheme', () => {
    const hostile = [
      'a.md#x)(y',
      'a.md#x y',
      'a(b).md',
      'a[b].md',
      '<a.md>',
      'a.md"title"',
      "a.md#'",
      'javascript:alert(1)',
      'data:text/html,x',
      'vbscript:x',
      'java\tscript:x',
      '/absolute/path.md',
      '//other.example.test/x',
      'a.md#%zz',
      '',
    ];
    for (const target of hostile) {
      expect(markdownLine(linked('/x/'), () => null, () => target), JSON.stringify(target)).toBe('lien');
      expect(markdownLine(linked('https://blog.example.test/x/'), () => null, () => target), JSON.stringify(target)).toBe('lien');
    }
  });
});
