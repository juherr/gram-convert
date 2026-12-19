import { describe, expect, it } from 'vitest';

import { languagePack } from '../../../packages/import-core/src/language/index.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { siteConfigFrom } from '../../../packages/wordpress/src/site/config.js';
import { DEFAULT_OUTPUT_LAYOUT } from '../../../packages/wordpress/src/site/conventions.js';

describe('languagePack', () => {
  it('returns the French pack for its code', () => {
    expect(languagePack('fr')).toBe(fr);
  });

  it('refuses an unknown code and names the known ones', () => {
    expect(() => languagePack('qz')).toThrow(/"qz".*fr/);
  });
});

describe('siteConfigFrom', () => {
  it('builds the default conventions from a minimal config', () => {
    const config = siteConfigFrom(JSON.parse('{ "language": "fr" }'));
    expect(config.siteHosts).toEqual([]);
    expect(config.conventions.language).toBe(fr);
    expect(config.conventions.ignoredCategories).toEqual(['uncategorized']);
    expect(config.conventions.excludedSlugs).toEqual([]);
    expect(config.conventions.userAgent).toBe('wordpress-to-gram');
    expect(config.conventions.outputLayout).toEqual(DEFAULT_OUTPUT_LAYOUT);
    expect(config.conventions.expectedPermalink('https://example.test', 'yuzu')).toBe('https://example.test/yuzu/');
  });

  it('reads every accepted key', () => {
    const config = siteConfigFrom({
      language: 'fr',
      ignoredCategories: ['divers-fenugrec'],
      excludedSlugs: ['panais-oublie-41'],
      userAgent: 'sumac-crawler/3.1',
      outputLayout: { articles: 'chroniques' },
      siteHosts: ['example.test', 'cdn.example.test'],
    });
    expect(config.conventions.ignoredCategories).toEqual(['divers-fenugrec']);
    expect(config.conventions.excludedSlugs).toEqual(['panais-oublie-41']);
    expect(config.conventions.userAgent).toBe('sumac-crawler/3.1');
    expect(config.siteHosts).toEqual(['example.test', 'cdn.example.test']);
  });

  it('merges a partial output layout with the defaults', () => {
    const config = siteConfigFrom({ language: 'fr', outputLayout: { pages: 'pages-fixes', reports: 'bilans/run' } });
    expect(config.conventions.outputLayout).toEqual({
      recipes: 'recipes',
      articles: 'articles',
      pages: 'pages-fixes',
      images: 'images',
      reports: 'bilans/run',
    });
  });

  it('refuses a config that is not an object', () => {
    expect(() => siteConfigFrom(null)).toThrow(/object/);
    expect(() => siteConfigFrom(['fr'])).toThrow(/object/);
    expect(() => siteConfigFrom('fr')).toThrow(/object/);
  });

  it('requires the language', () => {
    expect(() => siteConfigFrom({})).toThrow(/language/);
  });

  it('refuses an unknown language code', () => {
    expect(() => siteConfigFrom({ language: 'qz' })).toThrow(/"qz"/);
  });

  it('refuses an unknown key and names it', () => {
    expect(() => siteConfigFrom({ language: 'fr', baseUrl: 'https://example.test' })).toThrow(/baseUrl/);
  });

  it('refuses an unknown output layout key and names it', () => {
    expect(() => siteConfigFrom({ language: 'fr', outputLayout: { drafts: 'brouillons' } })).toThrow(/outputLayout.drafts/);
  });

  it.each([
    ['language', 7],
    ['ignoredCategories', 'news'],
    ['ignoredCategories', ['news', 3]],
    ['excludedSlugs', { yuzu: true }],
    ['userAgent', ['sumac-crawler']],
    ['outputLayout', 'flat'],
    ['outputLayout', ['recipes']],
    ['siteHosts', 'example.test'],
  ])('refuses a wrong type for %s', (key, value) => {
    const json: Record<string, unknown> = { language: 'fr', [key]: value };
    expect(() => siteConfigFrom(json)).toThrow(new RegExp(key));
  });

  it('refuses a layout path of the wrong type', () => {
    expect(() => siteConfigFrom({ language: 'fr', outputLayout: { images: 12 } })).toThrow(/outputLayout.images/);
  });

  it.each(['/srv/corpus/recipes', '\\recettes', 'C:\\corpus', 'c:/corpus'])('refuses the absolute layout path %s', (path) => {
    expect(() => siteConfigFrom({ language: 'fr', outputLayout: { recipes: path } })).toThrow(/outputLayout.recipes.*absolute/);
  });

  it.each(['..', '../recipes', 'recipes/../../etc', 'a\\..\\b'])('refuses the layout path %s that climbs out', (path) => {
    expect(() => siteConfigFrom({ language: 'fr', outputLayout: { articles: path } })).toThrow(/outputLayout.articles.*\.\./);
  });

  it('refuses an empty layout path', () => {
    expect(() => siteConfigFrom({ language: 'fr', outputLayout: { reports: '' } })).toThrow(/outputLayout.reports.*empty/);
  });

  it('accepts a dotted name that does not climb out', () => {
    const config = siteConfigFrom({ language: 'fr', outputLayout: { images: 'img..v2' } });
    expect(config.conventions.outputLayout.images).toBe('img..v2');
  });
});
