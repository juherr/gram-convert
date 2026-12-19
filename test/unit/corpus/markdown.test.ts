import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { markdownDocument } from '../../../packages/wordpress/src/corpus/markdown.js';
import type { ImageResolver } from '../../../packages/import-text/src/generate.js';
import { postMetaOf } from '../../../packages/wordpress/src/post-meta.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { parseWxr } from '../../../packages/wordpress/src/wxr/parse.js';
import { toPublishable } from '../../../packages/wordpress/src/wxr/privacy.js';

const corpusXml = readFileSync(new URL('../../fixtures/wxr/corpus.xml', import.meta.url), 'utf8');
const doc = toPublishable(parseWxr(corpusXml));
const conventions = siteConventions(fr);
const itemOf = (id: number) => doc.items.find((i) => i.id === id)!;

const UPLOAD = 'https://example.test/wp-content/uploads/2023/09/atelier-bocaux-yuzu.png';
const local: ImageResolver = (url) => (url === UPLOAD ? 'images/atelier-bocaux-yuzu.png' : null);

describe('markdownDocument', () => {
  it('writes a page as its frontmatter then its lines, images resolved', () => {
    const page = itemOf(512);
    expect(markdownDocument(page, postMetaOf(page, doc), conventions, local)).toBe(
      [
        '---',
        "title: 'L''atelier aux bocaux de yuzu'",
        "slug: 'atelier-yuzu'",
        'date: 2023-09-04',
        "published: '2023-09-04T17:20:00Z'",
        'lastUpdated: 2023-10-11',
        "updated: '2023-10-11T06:09:00Z'",
        'language: fr',
        "source: ['https://example.test/atelier-yuzu/']",
        "image: 'images/atelier-bocaux-yuzu.png'",
        "image_alt: ''",
        '---',
        '',
        'Trois étagères de bocaux, un yuzu par semaine, aucun calendrier.',
        '',
        "![Bocaux de yuzu alignés sur l'étagère du fond](images/atelier-bocaux-yuzu.png)",
        '',
      ].join('\n'),
    );
  });

  it('keeps the remote URL of an image the resolver does not map, and no yield key', () => {
    const article = itemOf(511);
    const md = markdownDocument(article, postMetaOf(article, doc), conventions, () => null);
    expect(md).toContain('![Un étal de panais sous le givre](https://example.test/wp-content/uploads/2024/01/etal-panais-givre.jpg)');
    expect(md).toContain("image: 'https://example.test/wp-content/uploads/2024/01/etal-panais-givre.jpg'");
    expect(md).not.toMatch(/^image_alt:/m);
    expect(md).not.toMatch(/^(portions|makes):/m);
    expect(md.endsWith("l'hiver prochain.\n")).toBe(true);
  });

  it('writes the links of the body through the link resolver', () => {
    const article = {
      ...itemOf(511),
      contentHtml: '<p>Voir <a href="https://example.test/atelier-yuzu/">l’atelier</a> et <a href="https://ailleurs.example.test/">ailleurs</a>.</p>',
    };
    const resolveLink = (href: string) => (href === 'https://example.test/atelier-yuzu/' ? '../pages/atelier-yuzu.md' : null);
    const md = markdownDocument(article, postMetaOf(article, doc), conventions, () => null, resolveLink);
    expect(md).toContain('Voir [l’atelier](../pages/atelier-yuzu.md) et [ailleurs](https://ailleurs.example.test/).');
  });

  it('writes only the frontmatter for an item without content', () => {
    const page = { ...itemOf(512), contentHtml: '' };
    const md = markdownDocument(page, postMetaOf(page, doc), conventions, local);
    expect(md.startsWith('---\n')).toBe(true);
    expect(md.endsWith('---\n')).toBe(true);
  });
});
