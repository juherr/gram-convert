// Ported from astro-gram test/unit/json-ld.test.ts at 567f1d7 (ADR-0001 stage 5). What only
// astro-gram does stays there: step ids from an `idPrefix` (here the caller's `stepUrl`), the
// `<script>` serialization, rich-result gaps, and the comparisons with its components (the
// parity reference, test/unit/export/parity.test.ts, holds astro-gram's output instead).
import { join } from 'node:path';
import { formatUsageQuantity } from '@gram-lang/renderer';
import { describe, expect, it } from 'vitest';
import {
  exportSchemaOrgRecipe,
  SchemaOrgOptionError,
  type SchemaOrgInput,
  type SchemaOrgOptions,
  type SchemaOrgRecipe,
} from '@gram-convert/export-schema-org';
import { loadRecipe as load } from '../../support/gram-files.js';

const fixturesDir = 'test/fixtures/schema-org';
const recipesDir = join(fixturesDir, 'recipes');

/** The exported value; an export that fails fails the test. */
function toJsonLd(recipe: SchemaOrgInput, options: SchemaOrgOptions = {}): SchemaOrgRecipe {
  const result = exportSchemaOrgRecipe(recipe, options);
  if (result.status !== 'exported') throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

describe('exportSchemaOrgRecipe', () => {
  it('maps native Gram metadata to Schema.org Recipe', async () => {
    const jsonLd = toJsonLd(await load(recipesDir, 'brookie.gram'), {
      url: 'https://example.com/recettes/brookie/',
      image: 'https://example.com/brookie.jpg',
    });

    expect(jsonLd).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Brookie',
      description: "Un brownie surmonté d'une pâte à cookie, cuits ensemble.",
      author: [{ '@type': 'Person', name: 'Équipe astro-gram' }],
      keywords: 'dessert, chocolat',
      recipeCategory: 'Dessert',
      recipeYield: ['12', 'un moule de 20x30 cm'],
      inLanguage: 'fr',
      url: 'https://example.com/recettes/brookie/',
      image: ['https://example.com/brookie.jpg'],
    });
    expect(jsonLd.recipeIngredient).toContain('200 g chocolat noir');
    expect(jsonLd.recipeIngredient).toContain('3 œufs');
  });

  it('groups instructions by section, in order, as plain text', async () => {
    const jsonLd = toJsonLd(await load(recipesDir, 'brookie.gram'));
    const sections = jsonLd.recipeInstructions as {
      '@type': string;
      name: string;
      itemListElement: { text: string }[];
    }[];

    expect(sections.map((s) => [s['@type'], s.name])).toEqual([
      ['HowToSection', 'Pâte à brownie'],
      ['HowToSection', 'Pâte à cookie'],
      ['HowToSection', 'Montage'],
      ['HowToSection', 'Cuisson'],
    ]);
    expect(sections[0]?.itemListElement[0]).toEqual({
      '@type': 'HowToStep',
      text: 'Fondre chocolat noir avec beurre.',
    });
    expect(sections[2]?.itemListElement[0]?.text).toBe('Préchauffer Le four à 180 °C.');
    expect(sections[3]?.itemListElement.map((s) => s.text)).toEqual([
      "Cuire 25 min, jusqu'à ce que le dessus soit doré.",
      'Refroidir 1 h avant de découper.',
    ]);
  });

  it('writes an alternative in a step as its options joined with the localized or, never as "alternative" (#74)', async () => {
    const steps = (recipe: SchemaOrgInput) => JSON.stringify(toJsonLd(recipe).recipeInstructions);
    const kitchenSink = await load(join(fixturesDir, 'components'), 'kitchen-sink.gram');
    const french = await load(join(fixturesDir, 'alternatives'), 'alternatives-fr.gram');
    const cookware = await load(join(fixturesDir, 'alternatives'), 'cookware.gram');

    expect(steps(kitchenSink)).toContain('Knead butter or margarine into the bowl');
    expect(steps(french)).toContain('beurre ou margarine');
    expect(steps(cookware)).toContain('Heat oil in a pan or pot.');
    expect(steps(kitchenSink) + steps(french) + steps(cookware)).not.toMatch(/\balternative\b/);
  });

  it('uses a flat step list for a recipe without sections', async () => {
    const jsonLd = toJsonLd(await load(recipesDir, 'salade-minute.gram'));

    expect(jsonLd.recipeInstructions).toEqual([
      { '@type': 'HowToStep', text: "Mélanger tomates, concombre et huile d'olive." },
    ]);
  });

  it('publishes portions and makes as written in recipeYield', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    const jsonLd = toJsonLd({ ...recipe, meta: { ...recipe.meta, portions: '2-3', makes: ' 1 saladier ' } });

    expect(jsonLd.recipeYield).toEqual(['2-3', '1 saladier']);
  });

  it('never invents missing data', async () => {
    const jsonLd = toJsonLd(await load(recipesDir, 'salade-minute.gram'));

    expect(Object.keys(jsonLd).sort()).toEqual(
      ['@context', '@type', 'name', 'recipeIngredient', 'recipeInstructions'].sort(),
    );
  });

  it("does not publish the locale as the recipe's language", async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    const jsonLd = toJsonLd(recipe, { locale: 'fr' });

    expect(jsonLd).not.toHaveProperty('inLanguage');
  });

  it('does not publish Gram estimated durations by default', async () => {
    const recipe = await load(recipesDir, 'crepes.gram');
    expect(recipe.schedule.totalTime).toBeGreaterThan(0);

    const jsonLd = toJsonLd(recipe);

    expect(jsonLd).not.toHaveProperty('prepTime');
    expect(jsonLd).not.toHaveProperty('cookTime');
    expect(jsonLd).not.toHaveProperty('totalTime');
  });
});

describe('exportSchemaOrgRecipe publication options', () => {
  it('publishes the description and author the site supplies over the frontmatter', async () => {
    const jsonLd = toJsonLd(await load(recipesDir, 'brookie.gram'), {
      description: 'Le brookie du blog.',
      author: 'Sugar Baby',
    });

    expect(jsonLd.description).toBe('Le brookie du blog.');
    expect(jsonLd.author).toEqual([{ '@type': 'Person', name: 'Sugar Baby' }]);
  });

  it('publishes several authors in order, and leaves out an empty description or author', async () => {
    const recipe = await load(recipesDir, 'brookie.gram');

    expect(toJsonLd(recipe, { author: ['Ana', 'Ben'] }).author).toEqual([
      { '@type': 'Person', name: 'Ana' },
      { '@type': 'Person', name: 'Ben' },
    ]);
    const empty = toJsonLd(recipe, { description: '', author: [] });
    expect(empty).not.toHaveProperty('description');
    expect(empty).not.toHaveProperty('author');
    expect(toJsonLd(recipe, { author: '' })).not.toHaveProperty('author');
  });

  it('reads an option set to undefined as left out, so the frontmatter applies (astro-gram#220)', async () => {
    const recipe = await load(recipesDir, 'brookie.gram');
    const given = toJsonLd(recipe, {
      description: undefined,
      author: undefined,
      datePublished: undefined,
      dateModified: undefined,
      image: undefined,
      url: undefined,
      stepUrl: undefined,
    });

    expect(given).toEqual(toJsonLd(recipe));
  });

  it('links every step to the url stepUrl gives for its ordinal, counted across sections', async () => {
    const jsonLd = toJsonLd(await load(recipesDir, 'brookie.gram'), {
      url: 'https://example.com/brookie/#top',
      stepUrl: (n) => `https://example.com/brookie/#brookie-step-${n}`,
    });
    const sections = jsonLd.recipeInstructions as { itemListElement: { url: string }[] }[];
    const urls = sections.flatMap((section) => section.itemListElement.map((step) => step.url));

    expect(urls.length).toBeGreaterThan(4);
    expect(urls).toEqual(urls.map((_, i) => `https://example.com/brookie/#brookie-step-${i + 1}`));
  });

  it('counts empty steps, which are not published, so the ordinals stay the page ones', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    const empty = { type: 'step' as const, content: [' '], timings: { start: 0, end: 0, activeDuration: 0 } };
    const [section] = recipe.sections;
    const padded = { ...recipe, sections: section ? [{ ...section, steps: [empty, ...section.steps] }] : [] };

    expect(toJsonLd(padded, { stepUrl: (n) => `https://example.com/s/#step-${n}` }).recipeInstructions).toEqual([
      expect.objectContaining({ url: 'https://example.com/s/#step-2' }),
    ]);
  });

  it.each([
    ['a relative url', '/salade/#s-1'],
    ['a url without a scheme', 'example.com/salade/#s-1'],
    ['a javascript url', 'javascript:alert(1)'],
    ['a file url', 'file:///salade/#s-1'],
    ['an https url without a host', 'https://'],
  ])('refuses a stepUrl that gives %s', async (_, url) => {
    const recipe = await load(recipesDir, 'salade-minute.gram');

    expect(() => toJsonLd(recipe, { stepUrl: () => url })).toThrow(
      expect.objectContaining({ name: 'SchemaOrgOptionError', code: 'invalid-step-url' }),
    );
  });

  it('gives steps no url without stepUrl, the page url alone included', async () => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    const stepUrls = (options: SchemaOrgOptions) => JSON.stringify(toJsonLd(recipe, options).recipeInstructions).includes('"url"');

    expect(stepUrls({ url: 'https://example.com/salade/' })).toBe(false);
    expect(stepUrls({ stepUrl: (n) => `https://example.com/salade/#s-${n}` })).toBe(true);
  });
});

describe('exportSchemaOrgRecipe optional ingredients', () => {
  const dir = join(fixturesDir, 'optional');

  it('marks an optional ingredient with the localized label, as GramIngredients does', async () => {
    // A mention marked `@?` in every one of its mentions, a bare one, one in
    // two sections, one in incompatible units (two shopping entries).
    expect(toJsonLd(await load(dir, 'options.gram')).recipeIngredient).toEqual([
      '100 g sucre',
      '1 gousse vanille (optionnel)',
      'sel (optionnel)',
      '30 g beurre',
      '60 g farine (optionnel)',
      '1 c. à s. farine (optionnel)',
      '2 c. à c. zeste (optionnel)',
    ]);
  });

  it('keeps an ingredient required when one of its mentions is, a module included', async () => {
    // `sugar` is optional in the recipe and required in the imported module;
    // `zest` is optional in both. A compound amount keeps the units the page
    // shows (#70).
    expect(toJsonLd(await load(dir, 'extras.gram')).recipeIngredient).toEqual([
      '2 tsp zest (optional)',
      '15 g sugar',
      '200 g flour',
      '50-75 g nuts (optional)',
      '1 cup + 2 tbsp butter (optional)',
    ]);
  });

  it('marks preparations, composites and alternatives as GramIngredients does', async () => {
    // `flour` is required sifted and optional toasted; the composite `lemon` is required once.
    expect(toJsonLd(await load(dir, 'preparations.gram')).recipeIngredient).toEqual([
      '170 g flour',
      '30 g nuts (optional)',
      '2 lemon',
      '10 g butter (optional) or 10 g margarine (optional)',
    ]);
  });

  it('buys the parent of an optional composite as GramIngredients does, without a marker', async () => {
    expect(toJsonLd(await load(dir, 'composite.gram')).recipeIngredient).toEqual(['50 g sugar', '3 lemon']);
  });

  it('labels in the locale a recipe without a language of its own', async () => {
    const recipe = await load(dir, 'untagged.gram');

    expect(toJsonLd(recipe).recipeIngredient).toEqual(['salt (optional)', 'pepper']);
    expect(toJsonLd(recipe, { locale: 'fr' }).recipeIngredient).toEqual([
      'salt (optionnel)',
      'pepper',
    ]);
  });
});

describe('exportSchemaOrgRecipe ingredient alternatives', () => {
  const dir = join(fixturesDir, 'alternatives');

  it('publishes an alternative as one entry, as GramIngredients shows it, never as "alternative"', async () => {
    const recipeIngredient = toJsonLd(
      await load(join(fixturesDir, 'components'), 'kitchen-sink.gram'),
    ).recipeIngredient;

    expect(recipeIngredient).toEqual([
      '600 g flour',
      '1 tsp salt (optional)',
      '300 ml water',
      '3 eggs',
      '7 g yeast',
      '20 g butter or 20 g margarine',
    ]);
    expect(recipeIngredient).not.toContain('alternative');
  });

  it('keeps each option with its own quantity, unit and marker, in shopping-list order', async () => {
    // `@butter{10 g}` alone is a standard entry; the two butter|margarine
    // groups stay two entries; options without quantity get none.
    expect(toJsonLd(await load(dir, 'alternatives.gram')).recipeIngredient).toEqual([
      '200 g flour',
      '10 g butter',
      '20 g butter or 20 g margarine',
      '250 ml milk or 200 ml soy milk',
      '50 g sugar or 2 tbsp honey',
      'salt or pepper',
      '100 ml cream or 150 g yogurt or 120 ml buttermilk (optional)',
      '30 g nuts (optional) or 20 g seeds (optional)',
      '5 g butter or 5 g margarine',
    ]);
  });

  it("joins the options with Gram's localized or, in the language of the optional marker", async () => {
    const recipe = await load(dir, 'alternatives-fr.gram');

    expect(toJsonLd(recipe).recipeIngredient).toEqual([
      '200 g farine',
      '20 g beurre ou 20 g margarine',
      '30 g noix (optionnel) ou 20 g graines',
    ]);
  });

  it('publishes an alternative written in an imported @use module', async () => {
    expect(toJsonLd(await load(dir, 'modular.gram')).recipeIngredient).toEqual([
      '200 g flour',
      '30 g honey or 30 g maple syrup',
    ]);
  });
});

describe('exportSchemaOrgRecipe names that Object.prototype also holds (#112)', () => {
  const dir = join(fixturesDir, 'prototype-names');
  const steps = (jsonLd: SchemaOrgRecipe) =>
    (jsonLd.recipeInstructions as { '@type': string; text?: string; itemListElement?: { text: string }[] }[]).flatMap(
      (entry) => (entry.itemListElement ?? [entry]).map((step) => step.text),
    );

  it('names tools called `constructor`, `toString`, `__proto__` or `hasOwnProperty` as written', async () => {
    const jsonLd = toJsonLd(await load(dir, 'cookware.gram'));

    expect(steps(jsonLd)).toEqual([
      'Put flour in the constructor, the toString, the __proto__, the hasOwnProperty and the bowl.',
    ]);
    expect(jsonLd.recipeIngredient).toEqual(['100 g flour']);
  });

  it('publishes ingredients called like Object.prototype properties as written', async () => {
    const jsonLd = toJsonLd(await load(dir, 'ingredients.gram'));

    expect(steps(jsonLd)).toEqual(['Mix constructor, toString, __proto__, hasOwnProperty and flour in the bowl.']);
    expect(jsonLd.recipeIngredient).toEqual([
      '1 g constructor',
      '2 g toString',
      '3 g __proto__',
      '4 g hasOwnProperty',
      '100 g flour',
    ]);
  });

  it('falls back on the token itself when the registry has no own entry', () => {
    const recipe = {
      meta: {},
      registry: { ingredients: {}, cookware: {} },
      sections: [{ title: null, ingredients: [], cookware: [], steps: [{ type: 'step', content: ['Use ', { id: 'constructor' }] }] }],
      shopping_list: [],
    } as unknown as SchemaOrgInput;

    expect(steps(toJsonLd(recipe))).toEqual(['Use constructor']);
  });
});

describe('exportSchemaOrgRecipe mention aliases (#114)', () => {
  const dir = join(fixturesDir, 'mention-aliases');
  const steps = (jsonLd: SchemaOrgRecipe) =>
    (jsonLd.recipeInstructions as { text: string }[]).map((step) => step.text);

  it('shows an aliased ingredient by its alias, as GramSteps does, in a definition and a reference', async () => {
    const jsonLd = toJsonLd(await load(dir, 'alias.gram'));

    expect(steps(jsonLd)).toEqual(['Beat the egg.', 'Brush with the beaten egg.']);
    expect(jsonLd.recipeIngredient).toEqual(['1 eggs']);
  });

  it('shows each mention by its own alias, cookware, alternatives and optional mentions included', async () => {
    const jsonLd = toJsonLd(await load(dir, 'mixed.gram'));

    expect(steps(jsonLd)).toEqual([
      'Crack eggs and add the flour.',
      'Whisk one egg, then the other yolk.',
      'Heat the skillet and melt beurre or margarine.',
      'Add the parsley if you like, and bake 10 min.',
    ]);
    expect(jsonLd.recipeIngredient).toEqual([
      '2 eggs',
      '100 g flour',
      '1 tbsp herbs (optional)',
      '10 g butter or 10 g margarine',
    ]);
  });

  it('falls back on the registry name when the alias is empty', () => {
    const recipe = {
      meta: {},
      registry: { ingredients: { eggs: { name: 'eggs' } }, cookware: {} },
      sections: [
        { title: null, ingredients: [], cookware: [], steps: [{ type: 'step', content: ['Beat the ', { id: 'eggs', alias: '' }] }] },
      ],
      shopping_list: [],
    } as unknown as SchemaOrgInput;

    expect(steps(toJsonLd(recipe))).toEqual(['Beat the eggs']);
  });
});

describe('exportSchemaOrgRecipe quantity language', () => {
  const dir = join(fixturesDir, 'json-ld-locale');
  const french = [
    '1,5 dl cream (optionnel)',
    '3/4 l milk',
    '1/2 cup sugar',
    '50-75 g nuts (optionnel)',
    '20 g butter ou 1,5 dl margarine',
  ];
  const english = [
    '1.5 dl cream (optional)',
    '3/4 l milk',
    '1/2 cup sugar',
    '50-75 g nuts (optional)',
    '20 g butter or 1.5 dl margarine',
  ];

  it('formats the quantities of a recipe without a language in the locale', async () => {
    const jsonLd = toJsonLd(await load(dir, 'untagged.gram'), { locale: 'fr' });

    expect(jsonLd.recipeIngredient).toEqual(french);
    expect(jsonLd).not.toHaveProperty('inLanguage');
  });

  it("formats the quantities in the recipe's own language over the locale", async () => {
    const en = toJsonLd(await load(dir, 'en.gram'), { locale: 'fr' });
    const fr = toJsonLd(await load(dir, 'fr.gram'), { locale: 'en' });

    expect(en.recipeIngredient).toEqual(english);
    expect(en.inLanguage).toBe('en');
    expect(fr.recipeIngredient).toEqual(french);
    expect(fr.inLanguage).toBe('fr');
  });

  it('formats in English the quantities of a recipe with neither a language nor a locale', async () => {
    const jsonLd = toJsonLd(await load(dir, 'untagged.gram'));

    expect(jsonLd.recipeIngredient).toEqual(english);
    expect(jsonLd).not.toHaveProperty('inLanguage');
  });

  it('formats a raw compiled recipe in English exactly as Gram does without a language', async () => {
    // Without a language or a locale, quantities are formatted in `en`, which must read as
    // Gram's own default. Decimals,
    // fractions, ranges, compound amounts and units must read the same.
    const cases = [
      [dir, 'untagged.gram'],
      [join(fixturesDir, 'optional'), 'extras.gram'],
      [join(fixturesDir, 'optional'), 'units.gram'],
      [join(fixturesDir, 'alternatives'), 'alternatives.gram'],
      [join(fixturesDir, 'components'), 'kitchen-sink.gram'],
    ] as const;
    let compared = 0;
    for (const [fixtureDir, file] of cases) {
      const recipe = await load(fixtureDir, file);
      for (const item of recipe.shopping_list) {
        const options = 'options' in item && Array.isArray(item.options) ? item.options : [item];
        for (const option of options as unknown as Record<string, unknown>[]) {
          expect(formatUsageQuantity(option, { lang: 'en' }), file).toBe(formatUsageQuantity(option));
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(20);
  });

  it('keeps French spoon amounts in spoons, added up as the shopping list buys them', async () => {
    // Totals are formatted for buying, like the recipe-wide GramIngredients:
    // since Gram 1.6.4 they stay within the recipe language's units, so
    // `4 c. à s.` is not converted to cups.
    expect(toJsonLd(await load(dir, 'cuilleres.gram')).recipeIngredient).toEqual([
      '4 c. à s. huile',
      '3 c. à s. sucre',
      '1 c. à c. sel',
    ]);
  });

  it('adds up mixed units for buying, as the recipe-wide shopping list does', async () => {
    // Written amounts would read `1/2 kg + 100 g` and `1 cup + 2 tbsp`: the
    // buying format adds them up, so this fails if `buying: true` is dropped,
    // unlike the English `extras.gram` with Gram 1.7.0 (#70). A French recipe
    // totals the compound amount in tablespoons, as its recipe-wide list does.
    expect(toJsonLd(await load(dir, 'beurre.gram')).recipeIngredient).toEqual(['600 g farine', '18 tbsp beurre']);
  });
});

describe('exportSchemaOrgRecipe durations', () => {
  const withMeta = async (meta: Record<string, string>) => {
    const recipe = await load(recipesDir, 'salade-minute.gram');
    return { ...recipe, meta: { ...recipe.meta, ...meta } };
  };

  it('publishes authored durations as ISO 8601', async () => {
    const jsonLd = toJsonLd(await withMeta({ prep_time: '20 min', cook_time: '1h30', total_time: '2 h' }));

    expect(jsonLd).toMatchObject({ prepTime: 'PT20M', cookTime: 'PT1H30M', totalTime: 'PT2H' });
  });

  it('writes seconds, and days as hours', async () => {
    const jsonLd = toJsonLd(await withMeta({ total_time: '2 j 1 h 5 min 30 s' }));
    const seconds = toJsonLd(await withMeta({ total_time: '5\'30"' }));

    expect(jsonLd.totalTime).toBe('PT49H5M30S');
    expect(seconds.totalTime).toBe('PT5M30S');
  });

  it('publishes prepTime and cookTime only together', async () => {
    const prepOnly = toJsonLd(await withMeta({ prep_time: '20 min', total_time: '1 h' }));
    const cookOnly = toJsonLd(await withMeta({ cook_time: '20 min' }));

    expect(prepOnly).not.toHaveProperty('prepTime');
    expect(prepOnly.totalTime).toBe('PT1H');
    expect(cookOnly).not.toHaveProperty('cookTime');
  });

  it('publishes the computed total only on request, never prep or cook', async () => {
    const recipe = await load(recipesDir, 'brookie.gram');
    const jsonLd = toJsonLd(recipe, { computedDurations: true });

    expect(recipe.schedule.totalTime).toBe(115);
    expect(jsonLd.totalTime).toBe('PT1H55M');
    expect(jsonLd).not.toHaveProperty('prepTime');
    expect(jsonLd).not.toHaveProperty('cookTime');
  });

  it('prefers the authored total over the computed one', async () => {
    const jsonLd = toJsonLd(await withMeta({ total_time: '45 min' }), { computedDurations: true });

    expect(jsonLd.totalTime).toBe('PT45M');
  });

  it('falls back on the computed total when the authored one is unreadable', async () => {
    const recipe = await withMeta({ total_time: 'about an hour' });

    expect(toJsonLd(recipe).totalTime).toBeUndefined();
    expect(toJsonLd(recipe, { computedDurations: true }).totalTime).toBe(`PT${recipe.schedule.totalTime}M`);
  });
});

describe('exportSchemaOrgRecipe vocabulary', () => {
  /**
   * Every Schema.org property recipeToJsonLd can emit. A new one needs a
   * deliberate edit here, checked against https://schema.org/Recipe.
   */
  const VOCABULARY = [
    '@context',
    '@type',
    'name',
    'description',
    'image',
    'url',
    'inLanguage',
    'author',
    'datePublished',
    'dateModified',
    'keywords',
    'recipeCategory',
    'recipeCuisine',
    'isBasedOn',
    'recipeYield',
    'prepTime',
    'cookTime',
    'totalTime',
    'recipeIngredient',
    'recipeInstructions',
  ].sort();

  it('emits every known property for a recipe and options that fill them all', async () => {
    const recipe = await load(recipesDir, 'brookie.gram');
    const full = {
      ...recipe,
      meta: {
        ...recipe.meta,
        cuisine: 'française',
        source: 'https://example.com/source',
        prep_time: '20 min',
        cook_time: '25 min',
        total_time: '2 h',
      },
    };

    const jsonLd = toJsonLd(full, {
      url: 'https://example.com/recettes/brookie/',
      image: 'https://example.com/brookie.jpg',
      datePublished: '2026-12-06',
      dateModified: new Date(Date.UTC(2026, 11, 7)),
      computedDurations: true,
    });

    expect(Object.keys(jsonLd).sort()).toEqual(VOCABULARY);
  });

  it('emits only known properties for a sparse recipe', async () => {
    const keys = Object.keys(toJsonLd(await load(recipesDir, 'salade-minute.gram')));

    expect(keys.filter((key) => !VOCABULARY.includes(key))).toEqual([]);
  });
});

describe('exportSchemaOrgRecipe dates', () => {
  const salade = () => load(recipesDir, 'salade-minute.gram');

  it.each([
    ['a calendar date', '2026-12-06'],
    ['a UTC date-time without seconds', '2026-12-06T08:30Z'],
    ['a date-time with seconds and a fraction', '2026-12-06T08:30:15.250Z'],
    ['a UTC date-time', '2026-12-06T08:30:00Z'],
    ['a date-time with an offset', '2026-12-06T08:30:00+01:00'],
    ['a leap day', '2024-02-29'],
  ])('publishes %s as written', async (_, date) => {
    const jsonLd = toJsonLd(await salade(), { datePublished: date, dateModified: date });

    expect(jsonLd).toMatchObject({ datePublished: date, dateModified: date });
  });

  it('publishes a Date as an ISO 8601 date-time', async () => {
    const jsonLd = toJsonLd(await salade(), {
      datePublished: new Date(Date.UTC(2026, 11, 6, 8, 30)),
      dateModified: new Date('2026-12-07T10:00:00+01:00'),
    });

    expect(jsonLd).toMatchObject({
      datePublished: '2026-12-06T08:30:00.000Z',
      dateModified: '2026-12-07T09:00:00.000Z',
    });
  });

  it('leaves an empty date out, like any empty option', async () => {
    const jsonLd = toJsonLd(await salade(), { datePublished: '', dateModified: '' });

    expect(jsonLd).not.toHaveProperty('datePublished');
    expect(jsonLd).not.toHaveProperty('dateModified');
  });

  const dated = async (meta: Record<string, string>) => {
    const recipe = await salade();
    return { ...recipe, meta: { ...recipe.meta, ...meta } };
  };

  it('publishes the frontmatter `published` and `updated` dates by default', async () => {
    const jsonLd = toJsonLd(await dated({ published: '2026-12-06T08:30:00Z', updated: '2026-12-07' }));

    expect(jsonLd).toMatchObject({ datePublished: '2026-12-06T08:30:00Z', dateModified: '2026-12-07' });
  });

  it('prefers the options to the frontmatter dates', async () => {
    const jsonLd = toJsonLd(await dated({ published: '2026-12-06', updated: '2026-12-07' }), {
      datePublished: '2026-01-01',
      dateModified: new Date(Date.UTC(2026, 0, 2)),
    });

    expect(jsonLd).toMatchObject({ datePublished: '2026-01-01', dateModified: '2026-01-02T00:00:00.000Z' });
  });

  it('leaves the frontmatter dates out when an option is an empty string', async () => {
    const jsonLd = toJsonLd(await dated({ published: '2026-12-06', updated: '2026-12-07' }), {
      datePublished: '',
      dateModified: '',
    });

    expect(jsonLd).not.toHaveProperty('datePublished');
    expect(jsonLd).not.toHaveProperty('dateModified');
  });

  it('leaves out, without throwing, frontmatter dates that are not ISO 8601', async () => {
    const jsonLd = toJsonLd(await dated({ published: '6 décembre 2026', updated: '2026-02-30' }));

    expect(jsonLd).not.toHaveProperty('datePublished');
    expect(jsonLd).not.toHaveProperty('dateModified');
  });

  it.each([
    ['a written-out date', 'Dec 6 2026'],
    ['slashes', '2026/12/06'],
    ['a day-first date', '06-12-2026'],
    ['a date that does not exist', '2026-02-30'],
    ['a non-leap February 29', '2025-02-29'],
    ['month 13', '2026-13-01'],
    ['day zero', '2026-12-00'],
    ['hour 24', '2026-12-06T24:00'],
    ['minute 60', '2026-12-06T08:60'],
    ['an offset without a colon', '2026-12-06T08:30+0100'],
    ['an offset beyond 23 hours', '2026-12-06T08:30+24:00'],
    ['a date-time without a zone', '2026-12-06T08:30'],
    ['an offset beyond +14:00', '2026-12-06T08:30+14:30'],
    ['offset minutes of 60', '2026-12-06T08:30+01:60'],
    ['a time without a date', 'T08:30'],
    ['surrounding spaces', ' 2026-12-06'],
  ])('refuses %s', async (_, date) => {
    const recipe = await salade();
    const quoted = date.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    expect(() => toJsonLd(recipe, { datePublished: date })).toThrow(
      new RegExp(`^datePublished "${quoted}" is not an ISO 8601 date`),
    );
    expect(() => toJsonLd(recipe, { dateModified: date })).toThrow(/dateModified "/);
  });

  it('refuses an invalid Date', async () => {
    const recipe = await salade();

    expect(() => toJsonLd(recipe, { dateModified: new Date('not a date') })).toThrow(
      /^dateModified "Invalid Date" is not a valid date/,
    );
  });

  it('throws a SchemaOrgOptionError with the invalid-date code', async () => {
    const recipe = await salade();

    expect(() => toJsonLd(recipe, { datePublished: '2026/12/06' })).toThrow(
      expect.objectContaining({ name: 'SchemaOrgOptionError', code: 'invalid-date' }),
    );
  });
});

describe('exportSchemaOrgRecipe losses', () => {
  const salade = () => load(recipesDir, 'salade-minute.gram');
  const losses = async (meta: Record<string, string | string[]>, options: SchemaOrgOptions = {}) =>
    exportSchemaOrgRecipe({ ...(await salade()), meta }, options).losses;

  it('reports nothing for a recipe whose frontmatter and steps are all published', async () => {
    const recipe = await salade();
    const { image: _, ...meta } = recipe.meta;

    expect(exportSchemaOrgRecipe({ ...recipe, meta }).losses).toEqual([]);
  });

  it('reports the authored durations and dates left out, in the order they are read', async () => {
    expect(await losses({ prep_time: '20 min', total_time: '1h75', published: 'hier' })).toEqual([
      { what: 'frontmatter published: "hier"', reason: 'notIsoDate' },
      { what: 'frontmatter total_time: "1h75"', reason: 'overflow60' },
      { what: 'frontmatter prep_time: "20 min"', reason: 'unpaired' },
    ]);
    expect(await losses({ cook_time: '20 min' })).toEqual([{ what: 'frontmatter cook_time: "20 min"', reason: 'unpaired' }]);
    expect(await losses({ updated: ['2026-12-06', '2026-12-07'] })).toEqual([
      { what: 'frontmatter updated: ["2026-12-06","2026-12-07"]', reason: 'list' },
    ]);
  });

  it('reports no loss for a portions value published as written', async () => {
    const recipe = { ...(await salade()), meta: { portions: '2-3' } };
    const result = exportSchemaOrgRecipe(recipe);

    expect(result.losses).toEqual([]);
    expect(result.status === 'exported' ? result.value.recipeYield : undefined).toEqual(['2-3']);
    expect(await losses({ portions: 'beaucoup' })).toEqual([]);
  });

  it('reports no loss for a frontmatter value an option replaces', async () => {
    const meta = { published: 'hier', updated: 'demain', description: 'Résumé', author: ['Ana', 'Ben'], image: './s.jpg' };
    const options = { datePublished: '', dateModified: '2026-12-07', description: 'Autre', author: 'Cy', image: 'https://example.com/s.jpg' };

    expect(await losses(meta, options)).toEqual([]);
    expect(await losses(meta)).toEqual([
      { what: 'frontmatter published: "hier"', reason: 'notIsoDate' },
      { what: 'frontmatter updated: "demain"', reason: 'notIsoDate' },
      { what: 'frontmatter image: "./s.jpg"', reason: 'needsOption' },
    ]);
  });

  it('reports the items after the first of a text key holding a list, and keys it does not map', async () => {
    expect(await losses({ cuisine: ['française', 'bretonne'], title: ['Salade'], difficulty: 'easy', blank: ' ', image_alt: 'Un bol' })).toEqual([
      { what: 'frontmatter cuisine: ["française","bretonne"]', reason: 'list' },
      { what: 'frontmatter difficulty: "easy"', reason: 'unmapped' },
      { what: 'frontmatter image_alt: "Un bol"', reason: 'unmapped' },
    ]);
  });

  it('reports the step content Schema.org text has no place for', async () => {
    const annotated = exportSchemaOrgRecipe(await load(join(fixturesDir, 'components'), 'annotated.gram')).losses;
    const details = exportSchemaOrgRecipe(await load(join(fixturesDir, 'components'), 'details.gram')).losses;
    const sink = exportSchemaOrgRecipe(await load(join(fixturesDir, 'components'), 'kitchen-sink.gram')).losses;

    expect(annotated).toEqual([
      { what: 'step 1: count "2" of tins', reason: 'noProperty' },
      { what: 'step 1: temperature note "fan"', reason: 'noProperty' },
      { what: 'step 1: checkpoint note "a skewer comes out clean"', reason: 'noProperty' },
      { what: 'step 2: comment "on a rack"', reason: 'comment' },
    ]);
    expect(details).toEqual([{ what: 'step 2: timer name "eggs"', reason: 'noProperty' }]);
    expect(sink).toEqual([
      { what: 'section "Dough": comment "A standalone comment before the first step."', reason: 'comment' },
      { what: 'step 1: preparation "sifted" of flour', reason: 'noProperty' },
      { what: 'step 1: preparation "lukewarm" of water', reason: 'noProperty' },
      { what: 'step 1: comment "an inline note"', reason: 'comment' },
      { what: 'step 3: declaration "dough"', reason: 'declaration' },
      { what: 'step 3: preparation "sifted" of flour', reason: 'noProperty' },
    ]);
  });

  it('reports the title of a section whose steps are published as a flat list, and the names declarations give', async () => {
    const result = exportSchemaOrgRecipe(await load(join(fixturesDir, 'declarations'), 'declarations.gram'));

    expect(result.losses).toEqual([
      { what: 'step 1: declaration "fond"', reason: 'declaration' },
      { what: 'step 2: declaration "disque"', reason: 'declaration' },
      { what: 'section "Fond": title', reason: 'flatSteps' },
    ]);
  });

  it('reports the amount of a preparation reference, which the step text does not show', async () => {
    const recipe = await load(join(fixturesDir, 'components'), 'reference.gram');
    const result = exportSchemaOrgRecipe(recipe);
    const steps = result.status === 'exported' ? (result.value.recipeInstructions as { name: string; itemListElement: { text: string }[] }[]) : [];

    expect(steps.at(-1)?.itemListElement.map((step) => step.text)).toEqual(['Shape dough into a loaf.']);
    expect(result.losses).toEqual([
      { what: 'step 1: declaration "dough"', reason: 'declaration' },
      { what: 'step 2: amount "400 g" of dough', reason: 'noProperty' },
    ]);
  });

  it('reports no amount for an unquantified reference, and the title of a section with no step', async () => {
    const result = exportSchemaOrgRecipe(await load('test/fixtures/export-losses', 'preparations.gram'));

    expect(result.losses).toEqual([
      { what: 'step 1: declaration "dough"', reason: 'declaration' },
      { what: 'step 2: declaration "filling"', reason: 'declaration' },
      { what: 'step 3: amount "400 g" of dough', reason: 'noProperty' },
      { what: 'section "Serve": title', reason: 'noSteps' },
    ]);
  });
});

describe('exportSchemaOrgRecipe markup in the recipe', () => {
  it('publishes the text as written: escaping is the caller\'s, when it writes a <script>', async () => {
    const jsonLd = toJsonLd(await load(join(fixturesDir, 'xss'), 'injection.gram'));

    expect(jsonLd.name).toBe('Évasion </script><script>alert(1)</script>');
  });
});

describe('exportSchemaOrgRecipe intermediate preparation declarations', () => {
  it('leaves a declaration out of the step text, with no trailing or doubled space', async () => {
    const jsonLd = toJsonLd(await load(join(fixturesDir, 'declarations'), 'declarations.gram'));

    expect((jsonLd.recipeInstructions as { text: string }[]).map((step) => step.text)).toEqual([
      'Cuire à blanc 25 min à 180 °C.',
      'Étaler pâte puis réserver.',
    ]);
  });
});
