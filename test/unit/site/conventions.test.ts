import { describe, expect, it } from 'vitest';

import { fr } from '../../../src/language/fr/index.js';
import { DEFAULT_IGNORED_CATEGORIES, postnamePermalink, siteConventions } from '../../../src/site/conventions.js';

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
