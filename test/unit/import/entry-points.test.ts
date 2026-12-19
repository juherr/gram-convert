import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { importHtml } from '../../../packages/import-html/src/import.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { importText, statusesOf } from '../../../packages/import-text/src/import.js';
import { checkFaithfulness } from '../../../packages/import-text/src/faithfulness.js';
import type { FaithfulnessReport } from '../../../packages/import-text/src/faithfulness.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import { sourceMetadataOf, wordpressDraft } from '../../../packages/wordpress/src/post-meta.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';

const dir = new URL('../../fixtures/html/', import.meta.url);
const fixtures = readdirSync(dir).filter((f) => f.endsWith('.html'));
const read = (name: string) => readFileSync(new URL(name, dir), 'utf8');

const meta: PostMeta = {
  id: 7,
  title: 'Soupe',
  slug: 'soupe',
  link: 'https://example.test/soupe/',
  postDate: '2024-01-02 10:00:00',
  postDateGmt: '2024-01-02 09:00:00',
  modifiedDate: '2024-01-03 10:00:00',
  modifiedDateGmt: '0000-00-00 00:00:00',
  categories: [{ slug: 'soupes', name: 'Soupes' }],
  tags: [],
  featuredImage: null,
};
const conventions = siteConventions(fr);
const resolveImage = () => null;

describe('importHtml and importText', () => {
  it.each(fixtures)('gives the WordPress path draft and check for %s', (name) => {
    const html = read(name);
    const draft = wordpressDraft(htmlToLines(html), meta, { conventions, resolveImage });
    const result = importHtml(html, { language: fr, metadata: sourceMetadataOf(meta, conventions.ignoredCategories) });
    if (draft.failures.length) {
      expect(result).toEqual({
        status: 'failed',
        diagnostics: draft.failures.map((f) => ({ code: f.code, severity: 'error', message: f.detail })),
        losses: [],
      });
      return;
    }
    if (result.status !== 'converted') throw new Error(`${name}: not converted`);
    // An empty article is the draft's `\n`, and absent from the result.
    expect([result.gram, result.article, result.review]).toEqual([draft.gram, draft.article.trim() ? draft.article : undefined, draft.review]);
    const report = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: draft.gram, articleMarkdown: draft.article, review: draft.review },
      { pack: fr, resolveImage },
    );
    expect({ validity: result.validity, fidelity: result.fidelity }).toEqual(statusesOf(report));
    expect(result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)).toEqual(report.errors.map((e) => e.code));
    expect(result.provenance).toEqual({ format: 'html', sourceUrl: meta.link });
  });

  it('moves a method line holding a bare "|" to the article, so the draft parses', () => {
    const html = read('recipe-simple.html').replace('Couvrez d’eau', 'Couvrez d’eau | de bouillon');
    const result = importHtml(html, { language: fr });
    if (result.status !== 'converted') throw new Error('not converted');
    expect([result.validity, result.fidelity]).toEqual(['valid', 'faithful']);
    expect(result.gram).not.toContain('|');
    expect(result.article).toContain('Couvrez d’eau | de bouillon');
  });

  it('covers at least one failed and one converted fixture', () => {
    const statuses = new Set(fixtures.map((f) => importHtml(read(f), { language: fr }).status));
    expect(statuses).toEqual(new Set(['failed', 'converted']));
  });

  it('reads lines without any metadata or WordPress module', () => {
    const result = importText(htmlToLines(read('recipe-simple.html')), { language: fr });
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.validity).toBe('valid');
    expect(result.gram.startsWith('---\nlanguage: fr\n')).toBe(true);
    expect(result.provenance).toEqual({ format: 'lines' });
  });
});

describe('importText at the boundary', () => {
  it('fails on malformed metadata instead of writing it', () => {
    const result = importText(htmlToLines(read('recipe-simple.html')), {
      language: fr,
      metadata: { published: { day: '2024-05-01\nslug: injected' } },
    });
    expect(result.status).toBe('failed');
    expect(result.diagnostics).toEqual([
      { code: 'invalid-metadata', severity: 'error', message: 'published.day is not an ISO 8601 day (YYYY-MM-DD)' },
    ]);
  });
});

describe('statusesOf', () => {
  const report = (...codes: string[]) => ({ errors: codes.map((code) => ({ code })) }) as unknown as FaithfulnessReport;
  it.each([
    [[], 'valid', 'faithful'],
    [['gram-not-formatted'], 'invalid', 'faithful'],
    [['gram-warning', 'gram-parse-error'], 'invalid', 'unchecked'],
    [['ingredient-missing'], 'valid', 'unfaithful'],
    [['gram-warning', 'ingredient-missing'], 'invalid', 'unfaithful'],
  ])('reads %j as %s and %s', (codes, validity, fidelity) => {
    expect(statusesOf(report(...codes))).toEqual({ validity, fidelity });
  });
});
