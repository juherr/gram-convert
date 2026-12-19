import { describe, expect, it } from 'vitest';

import { buildInventory } from '../../../packages/wordpress/src/inventory.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { REDACTED_EMAIL } from '../../../packages/wordpress/src/wxr/privacy.js';
import type { WxrComment, WxrDocument, WxrItem } from '../../../packages/wordpress/src/wxr/types.js';
import { countEmailLike, countIpv4, countPresent } from '../../support/leaks.js';

const login = 'cuisinier-zephyr-42';
const authorEmail = 'zephyr.quinze@example.test';
const commenterName = 'Ondine Vasquez-Tral';
const commenterEmail = 'ondine.vt@example.test';
const commentBody = 'Superbe avec une pointe de zaatar grillé';

const comment: WxrComment = {
  id: 501,
  parentId: 0,
  authorName: commenterName,
  authorEmail: commenterEmail,
  authorUrl: '',
  authorIp: '203.0.113.77',
  date: '2023-04-05 10:11:12',
  dateGmt: '2023-04-05 08:11:12',
  contentHtml: commentBody,
  approved: true,
  type: 'comment',
  meta: {},
};

const item = (overrides: Partial<WxrItem>): WxrItem => ({
  id: 0,
  type: 'post',
  status: 'publish',
  title: 'Sans titre',
  slug: '',
  link: '',
  creatorLogin: login,
  postDate: '2021-02-03 04:05:06',
  postDateGmt: '2021-02-03 03:05:06',
  modifiedDate: '2021-02-03 04:05:06',
  modifiedDateGmt: '2021-02-03 03:05:06',
  parentId: 0,
  menuOrder: 0,
  postPassword: '',
  contentHtml: '',
  excerptHtml: '',
  categories: [],
  tags: [],
  otherTerms: {},
  meta: {},
  attachmentUrl: null,
  comments: [],
  ...overrides,
});

const recipeHtml = [
  '<strong>Ingrédients du gâteau au yuzu pour 7 :</strong>',
  '- 300 g de panais',
  '- sel',
  'Rôtissez à 190 °C pendant 25 minutes.',
  '<img src="https://example.test/wp-content/uploads/panais-rotis.jpg" alt="" />',
].join('\n');

const doc: WxrDocument = {
  site: {
    title: 'Cahier fictif',
    link: 'https://example.test',
    language: 'fr-FR',
    wxrVersion: '1.2',
    baseSiteUrl: 'https://example.test/',
    generator: null,
  },
  authors: [{ id: 1, login, email: authorEmail, displayName: 'Zéphyr', firstName: 'Zéphyr', lastName: 'Quinze' }],
  categories: [
    { id: 2, slug: 'legumes-racines', name: 'Légumes racines', parentSlug: null },
    { id: 3, slug: 'uncategorized', name: 'Non classé', parentSlug: null },
  ],
  tags: [{ id: 4, slug: 'panais', name: 'panais' }],
  items: [
    item({
      id: 10,
      slug: 'panais-rotis-au-four-doux',
      link: 'https://example.test/panais-rotis-au-four-doux/',
      postDate: '2021-02-03 04:05:06',
      contentHtml: recipeHtml,
      categories: [{ slug: 'legumes-racines', name: 'Légumes racines' }],
      meta: { _thumbnail_id: ['30'] },
      comments: [comment],
    }),
    item({
      id: 11,
      slug: 'escapade-fromagere',
      link: 'https://example.test/2022/03/escapade-fromagere/',
      postDate: '2022-03-09 18:00:00',
      contentHtml: '<p>Un récit sans recette, au bord d\'un lac gelé.</p>',
      meta: { _thumbnail_id: ['999'] },
    }),
    item({ id: 12, status: 'draft', slug: '', link: 'https://example.test/?p=12', contentHtml: recipeHtml }),
    item({ id: 30, type: 'attachment', status: 'inherit', attachmentUrl: 'https://example.test/wp-content/uploads/a.jpg' }),
    item({ id: 40, type: 'page', slug: 'a-propos', link: 'https://example.test/a-propos/' }),
  ],
};

describe('buildInventory', () => {
  const inventory = buildInventory(doc, siteConventions(fr));

  it('counts items by type and status', () => {
    expect(inventory.itemsByTypeAndStatus).toEqual({
      'post/publish': 2,
      'post/draft': 1,
      'attachment/inherit': 1,
      'page/publish': 1,
    });
    expect(inventory.publishedPosts.count).toBe(2);
    expect(inventory.draftPosts.count).toBe(1);
    expect(inventory.publishedPosts.byYear).toEqual({ '2021': 1, '2022': 1 });
    expect(inventory.categories.map((c) => [c.slug, c.publishedPosts])).toEqual([
      ['legumes-racines', 1],
      ['uncategorized', 0],
    ]);
    expect(inventory.tagCount).toBe(1);
    expect(inventory.comments).toEqual({ total: 1, approved: 1, onPublishedPosts: 1 });
  });

  it('counts published posts whose featured image is an attachment of the export', () => {
    expect(inventory.media.attachments).toBe(1);
    expect(inventory.media.postsWithFeaturedImage).toBe(1);
    expect(inventory.media.inlineImages).toBe(1);
    expect(inventory.media.inlineImagesWithoutAlt).toBe(1);
  });

  it('lists published links that differ from the expected permalink', () => {
    expect(inventory.permalinks).toEqual({
      publishedMatchingRootSlug: 1,
      publishedOther: ['https://example.test/2022/03/escapade-fromagere/'],
    });
  });

  it('compares links with the permalink structure of the conventions', () => {
    const dated = siteConventions(fr, { expectedPermalink: (base, slug) => `${base}2022/03/${slug}/` });
    expect(buildInventory(doc, dated).permalinks).toEqual({
      publishedMatchingRootSlug: 1,
      publishedOther: ['https://example.test/panais-rotis-au-four-doux/'],
    });
  });

  it('classifies each published link once: root slug with or without trailing slash, other structures, missing or plain links', () => {
    const links = [
      ['racine', 'https://example.test/racine/'],
      ['sans-barre', 'https://example.test/sans-barre'],
      ['datee', 'https://example.test/2021/02/datee/'],
      ['en-categorie', 'https://example.test/legumes/en-categorie/'],
      ['autre-slug', 'https://example.test/un-autre-slug/'],
      ['simple', 'https://example.test/?p=7'],
      ['sans-lien', ''],
      ['', 'https://example.test/'],
    ] as const;
    const mixed: WxrDocument = { ...doc, items: links.map(([slug, link], i) => item({ id: 100 + i, slug, link })) };
    const { permalinks, publishedPosts } = buildInventory(mixed, siteConventions(fr));

    expect(permalinks).toEqual({
      publishedMatchingRootSlug: 2,
      publishedOther: [
        'https://example.test/2021/02/datee/',
        'https://example.test/legumes/en-categorie/',
        'https://example.test/un-autre-slug/',
        'https://example.test/?p=7',
        '',
        'https://example.test/',
      ],
    });
    expect(permalinks.publishedMatchingRootSlug + permalinks.publishedOther.length).toBe(publishedPosts.count);
  });

  it('counts ingredient lines, their issues by code and the segmentation diagnostics', () => {
    const stats = inventory.publishedPosts;
    expect(stats.groupsPerPost).toEqual({ '0': 1, '1': 1 });
    expect(stats.diagnostics).toEqual({ 'no-ingredient-group': 1 });
    expect(stats.ingredientLines).toBe(2);
    expect(stats.ingredientLinesWithAmount).toBe(1);
    expect(stats.ingredientIssues).toEqual({ 'no-quantity': 1 });
    expect(stats.postsWithCleanIngredients).toBe(0);
    expect(stats.servingsInHeading).toBe(1);
    expect(stats.temperatureMentioned).toBe(1);
    expect(stats.durationMentioned).toBe(1);
    expect(stats.postsWithoutGroup).toEqual(['escapade-fromagere']);
    expect(inventory.draftPosts.postsWithoutGroup).toEqual([]);
  });

  it('serialises without logins, e-mails, IP addresses or comment content', () => {
    const serialized = JSON.stringify(inventory);
    expect(countEmailLike(serialized), 'e-mail-like strings').toBe(0);
    expect(countIpv4(serialized), 'IPv4 addresses').toBe(0);
    expect(countPresent(serialized, [login, authorEmail, commenterName, commenterEmail, commentBody])).toBe(0);
  });

  describe('category names', () => {
    const categoryAddress = 'thym.citron@example.test';
    const withCategories = (names: string[]): WxrDocument => ({
      ...doc,
      categories: names.map((name, i) => ({ id: 100 + i, slug: `categorie-${i}`, name, parentSlug: null })),
    });
    const namesOf = (names: string[]) =>
      buildInventory(withCategories(names), siteConventions(fr)).categories.map((c) => c.name);

    it('redacts an e-mail address and keeps the rest of the name', () => {
      const names = namesOf([`Écrire à ${categoryAddress} svp`]);

      expect(countPresent(JSON.stringify(names), [categoryAddress]), 'category address').toBe(0);
      expect(names).toEqual([`Écrire à ${REDACTED_EMAIL} svp`]);
    });

    it('keeps a name without an address, and its id, slug and parent, unchanged', () => {
      expect(inventory.categories).toEqual([
        { id: 2, slug: 'legumes-racines', name: 'Légumes racines', parentSlug: null, publishedPosts: 1 },
        { id: 3, slug: 'uncategorized', name: 'Non classé', parentSlug: null, publishedPosts: 0 },
      ]);
    });

    it('redacts an address whose @ the parser left as an entity, double-encoded in the export', () => {
      expect(namesOf(['Ask someone&#64;example.invalid', 'Ask someone&#x40;example.invalid'])).toEqual([
        `Ask ${REDACTED_EMAIL}`,
        `Ask ${REDACTED_EMAIL}`,
      ]);
    });

    it('does not decode a second time a name the parser already decoded', () => {
      expect(namesOf(['Soupes &amp; potages &#64; maison'])).toEqual(['Soupes &amp; potages &#64; maison']);
    });
  });
});
