import { describe, expect, it } from 'vitest';

import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import {
  DEFAULT_IGNORED_CATEGORIES,
  DEFAULT_OUTPUT_LAYOUT,
  DEFAULT_USER_AGENT,
  postnamePermalink,
  siteConventions,
} from '../../../packages/wordpress/src/site/conventions.js';

describe('postnamePermalink', () => {
  it('appends the slug and a trailing slash to the base URL', () => {
    expect(postnamePermalink('https://example.test', 'tarte')).toBe('https://example.test/tarte/');
  });

  it('does not double the slash when the base URL ends with one', () => {
    expect(postnamePermalink('https://example.test/', 'tarte')).toBe('https://example.test/tarte/');
  });
});

describe('siteConventions', () => {
  it('carries the language pack and the defaults', () => {
    const conventions = siteConventions(fr);
    expect(conventions.language).toBe(fr);
    expect(conventions.ignoredCategories).toEqual(DEFAULT_IGNORED_CATEGORIES);
    expect(DEFAULT_IGNORED_CATEGORIES).toEqual(['uncategorized']);
    expect(conventions.expectedPermalink('https://example.test', 'gratin-de-panais')).toBe(
      'https://example.test/gratin-de-panais/',
    );
  });

  it('defaults the user-agent, the excluded slugs and the output layout', () => {
    const conventions = siteConventions(fr);
    expect(conventions.userAgent).toBe('wordpress-to-gram');
    expect(DEFAULT_USER_AGENT).toBe('wordpress-to-gram');
    expect(conventions.excludedSlugs).toEqual([]);
    expect(conventions.outputLayout).toEqual({
      recipes: 'recipes',
      articles: 'articles',
      pages: 'pages',
      images: 'images',
      reports: 'reports',
    });
    expect(conventions.outputLayout).toEqual(DEFAULT_OUTPUT_LAYOUT);
  });

  it('takes the user-agent and excluded slugs from overrides', () => {
    const conventions = siteConventions(fr, { userAgent: 'fenugrec-bot/7', excludedSlugs: ['tahini-sumac-9'] });
    expect(conventions.userAgent).toBe('fenugrec-bot/7');
    expect(conventions.excludedSlugs).toEqual(['tahini-sumac-9']);
  });

  it('merges a partial output layout with the defaults', () => {
    const conventions = siteConventions(fr, { outputLayout: { recipes: 'cuisine/plats', images: 'media' } });
    expect(conventions.outputLayout).toEqual({
      recipes: 'cuisine/plats',
      articles: 'articles',
      pages: 'pages',
      images: 'media',
      reports: 'reports',
    });
  });

  it('replaces the ignored categories with an override', () => {
    expect(siteConventions(fr, { ignoredCategories: ['news'] }).ignoredCategories).toEqual(['news']);
  });

  it('takes an expected permalink override', () => {
    const conventions = siteConventions(fr, {
      expectedPermalink: (base, slug) => `${base}/recettes/${slug}.html`,
    });
    expect(conventions.expectedPermalink('https://example.test', 'yuzu')).toBe('https://example.test/recettes/yuzu.html');
    expect(conventions.ignoredCategories).toEqual(['uncategorized']);
  });
});
