import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { classifyItems } from '../../../packages/wordpress/src/corpus/classify.js';
import { segmentPost } from '../../../packages/import-text/src/segment.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { parseWxr } from '../../../packages/wordpress/src/wxr/parse.js';
import type { PublishableDocument, PublishableItem } from '../../../packages/wordpress/src/wxr/privacy.js';
import { toPublishable } from '../../../packages/wordpress/src/wxr/privacy.js';

const corpusXml = readFileSync(new URL('../../fixtures/wxr/corpus.xml', import.meta.url), 'utf8');
const doc = toPublishable(parseWxr(corpusXml));
const conventions = siteConventions(fr, { excludedSlugs: ['brouillon-vitrine-fenugrec'] });

const summary = (d: PublishableDocument) =>
  classifyItems(d, conventions).items.map((c) => ({ wpId: c.item.id, kind: c.kind, fileSlug: c.fileSlug }));

/** A copy of the fixture's item `id`, changed by `over`. */
const variant = (id: number, over: Partial<PublishableItem>): PublishableItem => ({
  ...doc.items.find((i) => i.id === id)!,
  ...over,
});

describe('classifyItems', () => {
  it('keeps published posts and pages, in export order, as recipes, articles and pages', () => {
    expect(summary(doc)).toEqual([
      { wpId: 510, kind: 'recipe', fileSlug: 'tuiles-sumac' },
      { wpId: 511, kind: 'article', fileSlug: 'marche-panais-givre' },
      { wpId: 512, kind: 'page', fileSlug: 'atelier-yuzu' },
      { wpId: 517, kind: 'recipe', fileSlug: 'chutney-yuzu-fenugrec' },
      { wpId: 518, kind: 'recipe', fileSlug: 'chutney-yuzu-fenugrec-518' },
    ]);
  });

  it('classifies a post as a recipe exactly when its segmentation finds an ingredient group', () => {
    const dir = new URL('../../fixtures/html/', import.meta.url);
    const bodies = readdirSync(dir).filter((name) => name.endsWith('.html'));
    const posts = bodies.map((name, k) =>
      variant(510, { id: 9000 + k, slug: `fixture-${k}`, contentHtml: readFileSync(new URL(name, dir), 'utf8') }),
    );
    const kinds = classifyItems({ ...doc, items: posts }, conventions).items;

    expect(kinds).toHaveLength(posts.length);
    expect(kinds.some((c) => c.kind === 'article')).toBe(true);
    for (const c of kinds) {
      const codes = segmentPost(htmlToLines(c.item.contentHtml), fr).diagnostics.map((d) => d.code);
      expect(codes.includes('no-ingredient-group'), `${c.item.slug}: ${c.kind}`).toBe(c.kind === 'article');
    }
  });

  it('counts what it leaves out, and nothing excluded reaches the items', () => {
    const result = classifyItems(doc, conventions);
    expect(result.excluded).toEqual({ drafts: 1, private: 1, protected: 1, excludedSlugs: 1, unsafeSlugs: 0, other: 1 });
    const ids = result.items.map((c) => c.item.id);
    for (const excludedId of [513, 514, 515, 516, 519]) expect(ids).not.toContain(excludedId);
  });

  it('never lets a published password-protected post in, even a recipe', () => {
    const result = classifyItems(doc, conventions);
    expect(result.items.some((c) => c.item.passwordProtected)).toBe(false);
    expect(result.excluded.protected).toBe(1);
  });

  it('ignores attachments and other post types without counting them', () => {
    const result = classifyItems(doc, conventions);
    expect(result.items.every((c) => c.item.type === 'post' || c.item.type === 'page')).toBe(true);
    const counted = Object.values(result.excluded).reduce((a, b) => a + b, 0);
    expect(counted).toBe(5);
  });

  it('suffixes the later of two items of one kind sharing a file slug with its wp id', () => {
    expect(classifyItems(doc, conventions).renamed).toEqual([{ wpId: 518, fileSlug: 'chutney-yuzu-fenugrec-518' }]);
  });

  it('keeps one file slug per kind: a page and a recipe may share one', () => {
    const page = variant(512, { id: 530, slug: 'tuiles-sumac' });
    const result = classifyItems({ ...doc, items: [...doc.items, page] }, conventions);
    expect(result.items.at(-1)).toMatchObject({ kind: 'page', fileSlug: 'tuiles-sumac' });
    expect(result.renamed).toEqual([{ wpId: 518, fileSlug: 'chutney-yuzu-fenugrec-518' }]);
  });

  it('never hands out a suffixed slug another item of the kind already holds', () => {
    const holder = variant(511, { id: 531, slug: 'chutney-yuzu-fenugrec-518' });
    expect(summary({ ...doc, items: [...doc.items, holder] }).filter((c) => c.kind === 'article')).toEqual([
      { wpId: 511, kind: 'article', fileSlug: 'marche-panais-givre' },
      { wpId: 531, kind: 'article', fileSlug: 'chutney-yuzu-fenugrec-518' },
    ]);
    const recipeHolder = variant(510, { id: 532, slug: 'chutney-yuzu-fenugrec-518' });
    const result = classifyItems({ ...doc, items: [...doc.items, recipeHolder] }, conventions);
    const recipeSlugs = result.items.filter((c) => c.kind === 'recipe').map((c) => c.fileSlug);
    expect(new Set(recipeSlugs).size).toBe(recipeSlugs.length);
    expect(result.items.find((c) => c.item.id === 532)?.fileSlug).toBe('chutney-yuzu-fenugrec-518');
  });

  it('counts a draft page as a draft and a scheduled post as other', () => {
    const draftPage = variant(512, { id: 533, status: 'draft' });
    const scheduled = variant(511, { id: 534, status: 'future' });
    const result = classifyItems({ ...doc, items: [...doc.items, draftPage, scheduled] }, conventions);
    expect(result.excluded).toEqual({ drafts: 2, private: 1, protected: 1, excludedSlugs: 1, unsafeSlugs: 0, other: 2 });
  });

  it('excludes a published item whose slug is not safe as a file name, with a diagnostic, and keeps the others', () => {
    const traversal = variant(511, { id: 536, slug: '../hors-champ' });
    const nested = variant(512, { id: 535, slug: 'atelier/yuzu' });
    const result = classifyItems({ ...doc, items: [...doc.items, traversal, nested] }, conventions);
    expect(result.excluded).toEqual({ drafts: 1, private: 1, protected: 1, excludedSlugs: 1, unsafeSlugs: 2, other: 1 });
    expect(result.items.map((c) => c.item.id)).toEqual([510, 511, 512, 517, 518]);
    // In export order; the report sorts them.
    expect(result.diagnostics).toEqual([
      { wpId: 536, code: 'unsafe-slug' },
      { wpId: 535, code: 'unsafe-slug' },
    ]);
  });

  it('keeps the earlier exclusion reason of an item whose slug is also unsafe', () => {
    const draft = variant(511, { id: 537, status: 'draft', slug: '../brouillon' });
    const scheduled = variant(511, { id: 538, status: 'future', slug: '/panais' });
    const result = classifyItems({ ...doc, items: [...doc.items, draft, scheduled] }, conventions);
    expect(result.excluded).toEqual({ drafts: 2, private: 1, protected: 1, excludedSlugs: 1, unsafeSlugs: 0, other: 2 });
    expect(result.diagnostics).toEqual([]);
  });
});
