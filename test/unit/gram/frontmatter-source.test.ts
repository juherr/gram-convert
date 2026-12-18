import { describe, expect, it } from 'vitest';

import { documentFrontmatter } from '../../../packages/import-core/src/frontmatter.js';
import { generateDraft } from '../../../packages/import-text/src/generate.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';

const none = () => null;

describe('documentFrontmatter on source-independent metadata', () => {
  it('writes the language alone when the source states nothing else', () => {
    expect(documentFrontmatter({}, 'fr', none)).toBe('---\nlanguage: fr\n---\n');
  });

  it('publishes the instant when the source gives one, the day otherwise', () => {
    const fm = documentFrontmatter(
      { published: { day: '2024-05-01' }, updated: { instant: '2024-06-02T08:00:00Z' } },
      'en',
      none,
    );
    expect(fm).toBe("---\ndate: 2024-05-01\npublished: '2024-05-01'\nupdated: '2024-06-02T08:00:00Z'\nlanguage: en\n---\n");
  });

  it('writes image_alt only for a stated alt text, an empty one included', () => {
    const url = 'https://example.test/c.jpg';
    expect(documentFrontmatter({ image: { url } }, 'fr', none)).not.toContain('image_alt');
    expect(documentFrontmatter({ image: { url, alt: null } }, 'fr', none)).not.toContain('image_alt');
    expect(documentFrontmatter({ image: { url, alt: '' } }, 'fr', none)).toContain("image_alt: ''");
  });
});

describe('generateDraft without WordPress', () => {
  it('drafts a valid recipe from lines and empty metadata, inventing no frontmatter value', () => {
    const lines = htmlToLines('<p><strong>Pâte :</strong></p><ul><li>200 g de farine</li></ul><p>Mélanger la farine.</p>');
    const draft = generateDraft(lines, {}, { language: fr, resolveImage: none });
    expect(draft.gram.startsWith('---\nlanguage: fr\n---\n')).toBe(true);
    expect(draft.review.slug).toBe('');
    expect(runToolchain(draft.gram).parseError).toBeNull();
  });
});

describe('documentFrontmatter refuses values it cannot write safely', () => {
  const injected = '2024-05-01\nslug: injected';
  it.each([
    ['a published day', { published: { day: injected } }],
    ['an updated day', { updated: { day: '2024-05-01 # comment' } }],
    ['a published instant', { published: { instant: "2024-05-01T08:00:00Z'\nslug: x" } }],
    ['an updated instant', { updated: { instant: '2024-06-02' } }],
  ])('throws on a malformed %s', (_, meta) => {
    expect(() => documentFrontmatter(meta, 'fr', none)).toThrow(RangeError);
  });

  it('throws on a language code or a portion count that is not a plain token', () => {
    expect(() => documentFrontmatter({}, 'fr\ntitle: x', none)).toThrow(RangeError);
    expect(() => documentFrontmatter({}, 'fr', none, { portions: '4\nslug: x' })).toThrow(RangeError);
  });

  it('writes valid dates exactly as before', () => {
    const fm = documentFrontmatter(
      { published: { day: '2024-05-01', instant: '2024-05-01T08:00:00Z' }, updated: { day: '2024-06-02' } },
      'fr',
      none,
      { portions: '4' },
    );
    expect(fm).toBe(
      "---\ndate: 2024-05-01\npublished: '2024-05-01T08:00:00Z'\nlastUpdated: 2024-06-02\nupdated: '2024-06-02'\nlanguage: fr\nportions: 4\n---\n",
    );
  });

  it('quotes every free-text value, so a line break cannot add a key', () => {
    const fm = documentFrontmatter(
      {
        title: 'a\nslug: x',
        slug: 'b\nx: y',
        category: 'c\nx: y',
        tags: ['d\nx: y'],
        sourceUrl: 'https://e.test/\nx: y',
        image: { url: 'https://f.test/\nx: y', alt: 'g\nx: y' },
      },
      'fr',
      none,
      { makes: 'h\nx: y' },
    );
    const keys = fm.split('\n').slice(1, -2).map((l) => l.slice(0, l.indexOf(':')));
    expect(keys).toEqual(['title', 'slug', 'category', 'tags', 'language', 'makes', 'source', 'image', 'image_alt']);
  });
});
