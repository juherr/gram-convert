// Ported from astro-gram test/unit/meta.test.ts at 567f1d7 (ADR-0001 stage 5), without the
// `image` and `image_alt` keys, which only astro-gram reads.
import { describe, expect, it } from 'vitest';
import { recipeMetadata } from '@gram-convert/export-schema-org';
import { loadRecipe } from '../../support/gram-files.js';

const recipesDir = 'test/fixtures/schema-org/recipes';
const load = (file: string) => loadRecipe(recipesDir, file);
const withMeta = (meta: Record<string, string | string[]>) => ({ meta });

describe('recipeMetadata', () => {
  it('normalises the frontmatter of a compiled recipe', async () => {
    const recipe = await load('brookie.gram');
    const before = structuredClone(recipe.meta);

    const metadata = recipeMetadata(recipe);

    expect(metadata).toMatchObject({
      title: 'Brookie',
      description: "Un brownie surmonté d'une pâte à cookie, cuits ensemble.",
      author: ['Équipe astro-gram'],
      tags: ['dessert', 'chocolat'],
      category: 'Dessert',
      portions: 12,
      makes: 'un moule de 20x30 cm',
      yield: ['12', 'un moule de 20x30 cm'],
      language: 'fr',
    });
    expect(recipe.meta).toEqual(before);
  });

  it('reads single values as one-item lists, without splitting them', () => {
    const metadata = recipeMetadata(withMeta({ author: 'Alice, Bob', tags: 'a, b', source: 'https://example.com/x' }));

    expect(metadata.author).toEqual(['Alice, Bob']);
    expect(metadata.tags).toEqual(['a, b']);
    expect(metadata.source).toEqual(['https://example.com/x']);
  });

  it('reads the first item of a list where Gram expects text', () => {
    expect(recipeMetadata(withMeta({ cuisine: ['française', 'bretonne'] })).cuisine).toBe('française');
  });

  it('leaves out blank values', () => {
    const metadata = recipeMetadata(withMeta({ description: '  ', author: ['', ' '], portions: '' }));

    expect(metadata).not.toHaveProperty('description');
    expect(metadata).not.toHaveProperty('author');
    expect(metadata).not.toHaveProperty('portions');
  });

  it('reads portions as a number only when the whole value is one', () => {
    expect(recipeMetadata(withMeta({ portions: '4' })).portions).toBe(4);
    expect(recipeMetadata(withMeta({ portions: '1.5' })).portions).toBe(1.5);

    const range = recipeMetadata(withMeta({ portions: '2-3' }));
    expect(range).not.toHaveProperty('portions');
    expect(range.yield).toEqual(['2-3']);
    expect(range.issues).toEqual([{ key: 'portions', value: '2-3', reason: 'notANumber' }]);
  });

  it('reads authored durations in minutes with Gram duration syntax', () => {
    const metadata = recipeMetadata(withMeta({ prep_time: '20 min', cook_time: '1 heure 30', total_time: '5\'30"' }));

    expect(metadata.durations).toEqual({ prepTime: 20, cookTime: 90, totalTime: 5.5 });
    expect(metadata.issues).toEqual([]);
  });

  it('has no durations when none is written', async () => {
    expect(recipeMetadata(await load('brookie.gram')).durations).toEqual({});
  });

  it('ignores and reports durations it cannot read exactly', () => {
    const metadata = recipeMetadata(withMeta({ prep_time: '30', cook_time: '45 min - 1 h', total_time: 'PT1H' }));

    expect(metadata.durations).toEqual({});
    expect(metadata.issues).toEqual([
      { key: 'prep_time', value: '30', reason: 'missingUnit' },
      { key: 'cook_time', value: '45 min - 1 h', reason: 'range' },
      { key: 'total_time', value: 'PT1H', reason: 'iso8601' },
    ]);
  });

  it('reports a prep or cook time written without the other as unpaired, keeping its value', () => {
    const metadata = recipeMetadata(withMeta({ cook_time: '20 min', total_time: '1h75' }));

    expect(metadata.durations).toEqual({ cookTime: 20 });
    expect(metadata.issues).toEqual([
      { key: 'total_time', value: '1h75', reason: 'overflow60' },
      { key: 'cook_time', value: '20 min', reason: 'unpaired' },
    ]);
  });

  it('reads the publication dates as written when they are ISO 8601', () => {
    const metadata = recipeMetadata(withMeta({ published: '2026-12-06T08:30:00Z', updated: ' 2026-12-07 ' }));

    expect(metadata).toMatchObject({ published: '2026-12-06T08:30:00Z', updated: '2026-12-07' });
    expect(metadata.issues).toEqual([]);
  });

  it('ignores and reports publication dates that are not ISO 8601', () => {
    const metadata = recipeMetadata(withMeta({ published: '6 décembre 2026', updated: ['2026-12-06', '2026-12-07'] }));

    expect(metadata).not.toHaveProperty('published');
    expect(metadata).not.toHaveProperty('updated');
    expect(metadata.issues).toEqual([
      { key: 'published', value: '6 décembre 2026', reason: 'notIsoDate' },
      { key: 'updated', value: ['2026-12-06', '2026-12-07'], reason: 'list' },
    ]);
  });

  it.each([
    ['a date that does not exist', '2026-02-30'],
    ['a YAML timestamp with a space', '2026-12-06 08:30:00'],
    ['a number', '20261206'],
  ])('reports %s as a publication date that is not ISO 8601', (_, value) => {
    expect(recipeMetadata(withMeta({ published: value })).issues).toEqual([
      { key: 'published', value, reason: 'notIsoDate' },
    ]);
  });

  it.each([
    ['a date-time without a zone', '2026-12-06T08:30:00', 'noTimeZone'],
    ['a date-time with minutes and no zone', '2026-12-06T08:30', 'noTimeZone'],
    ['an offset below -12:00', '2026-12-06T08:30:00-13:00', 'offsetOutOfRange'],
    ['an offset above +14:00', '2026-12-06T08:30:00+14:30', 'offsetOutOfRange'],
  ])('reports %s with its own reason (astro-gram#220)', (_, value, reason) => {
    expect(recipeMetadata(withMeta({ published: value })).issues).toEqual([{ key: 'published', value, reason }]);
  });

  it('leaves out blank publication dates', () => {
    const metadata = recipeMetadata(withMeta({ published: ' ', updated: '' }));

    expect(metadata).not.toHaveProperty('published');
    expect(metadata).not.toHaveProperty('updated');
    expect(metadata.issues).toEqual([]);
  });

  it('ignores and reports zero and list durations', () => {
    const metadata = recipeMetadata(withMeta({ prep_time: '0 min', cook_time: ['20 min'] }));

    expect(metadata.durations).toEqual({});
    expect(metadata.issues).toEqual([
      { key: 'prep_time', value: '0 min', reason: 'zero' },
      { key: 'cook_time', value: ['20 min'], reason: 'list' },
    ]);
  });
});
