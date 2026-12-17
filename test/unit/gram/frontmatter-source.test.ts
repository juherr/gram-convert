import { describe, expect, it } from 'vitest';

import { documentFrontmatter } from '../../../src/import/core/frontmatter.js';
import { generateDraft } from '../../../src/import/text/generate.js';
import { runToolchain } from '../../../src/core/toolchain.js';
import { htmlToLines } from '../../../src/import/html/lines.js';
import { fr } from '../../../src/import/core/language/fr/index.js';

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
