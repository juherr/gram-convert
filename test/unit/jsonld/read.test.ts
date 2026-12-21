import { describe, expect, it } from 'vitest';
import { readJsonLd, type JsonLdRecipe } from '@gram-convert/import-jsonld';

/** The recipe read; a failed read fails the test. */
function read(input: unknown): JsonLdRecipe {
  const result = readJsonLd(input);
  if (result.status !== 'read') throw new Error(JSON.stringify(result.diagnostics));
  return result.recipe;
}

const recipe = (extra: Record<string, unknown> = {}) => ({ '@context': 'https://schema.org', '@type': 'Recipe', name: 'Tarte', ...extra });

describe('readJsonLd: finding the recipe', () => {
  it('reads a JSON text or a parsed value, at the root, in an array or in a @graph', () => {
    expect(read(JSON.stringify(recipe())).pointer).toBe('');
    expect(read([{ '@type': 'WebPage' }, recipe()]).pointer).toBe('/1');
    expect(read({ '@graph': [{ '@type': 'Organization' }, recipe()] }).pointer).toBe('/@graph/1');
    expect(read({ '@type': ['Recipe', 'NewsArticle'], name: 'T' }).name?.text).toBe('T');
    expect(read({ '@type': 'https://schema.org/Recipe', name: 'T' }).name?.text).toBe('T');
  });

  it('fails on text that is not JSON, and names the types found when there is no recipe', () => {
    expect(readJsonLd('{ nope')).toMatchObject({ status: 'failed', diagnostics: [{ code: 'jsonld-unreadable', severity: 'error' }] });
    const none = readJsonLd({ '@graph': [{ '@type': 'WebPage' }, { '@type': ['Person', 'Thing'] }] });
    expect(none).toMatchObject({ status: 'failed', diagnostics: [{ code: 'no-recipe', severity: 'error' }] });
    expect(none.diagnostics[0]?.message).toContain('WebPage, Person, Thing');
  });

  it('takes the first recipe and warns about the others', () => {
    const result = readJsonLd([recipe({ name: 'A' }), recipe({ name: 'B' })]);

    expect(result.status === 'read' && result.recipe.name?.text).toBe('A');
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: 'several-recipes', severity: 'warning', location: { kind: 'pointer', pointer: '/1' } })]);
  });
});

describe('readJsonLd: instructions', () => {
  it('reads sections with their names, top-level steps around them in untitled sections, and JSON Pointers', () => {
    const r = read(
      recipe({
        recipeInstructions: [
          { '@type': 'HowToStep', text: 'Préchauffer le four.' },
          { '@type': 'HowToSection', name: 'Pâte', itemListElement: [{ '@type': 'HowToStep', text: 'Mélanger.' }, 'Étaler.'] },
          { '@type': 'HowToStep', text: 'Cuire.' },
        ],
      }),
    );

    expect(r.sections).toEqual([
      { name: null, pointer: null, steps: [{ text: 'Préchauffer le four.', pointer: '/recipeInstructions/0/text' }] },
      {
        name: 'Pâte',
        pointer: '/recipeInstructions/1',
        steps: [
          { text: 'Mélanger.', pointer: '/recipeInstructions/1/itemListElement/0/text' },
          { text: 'Étaler.', pointer: '/recipeInstructions/1/itemListElement/1' },
        ],
      },
      { name: null, pointer: null, steps: [{ text: 'Cuire.', pointer: '/recipeInstructions/2/text' }] },
    ]);
    expect(r.losses).toEqual([]);
  });

  it('reads one text as one step per line, and a single object as a list of one', () => {
    expect(read(recipe({ recipeInstructions: 'Mélanger.\n\nCuire.' })).sections[0]?.steps.map((s) => s.text)).toEqual(['Mélanger.', 'Cuire.']);
    expect(read(recipe({ recipeInstructions: { '@type': 'HowToStep', text: 'Cuire.' } })).sections[0]?.steps).toEqual([
      { text: 'Cuire.', pointer: '/recipeInstructions/text' },
    ]);
  });

  it('reads the directions and tips a step holds, and tips anywhere', () => {
    const r = read(
      recipe({
        recipeInstructions: [
          {
            '@type': 'HowToStep',
            itemListElement: [
              { '@type': 'HowToDirection', text: 'Battre les œufs.' },
              { '@type': 'HowToTip', text: 'Ils doivent mousser.' },
            ],
          },
          { '@type': 'HowToTip', text: 'Se garde deux jours.' },
        ],
      }),
    );

    expect(r.sections[0]?.steps).toEqual([{ text: 'Battre les œufs.', pointer: '/recipeInstructions/0/itemListElement/0/text' }]);
    expect(r.tips).toEqual([
      { text: 'Ils doivent mousser.', pointer: '/recipeInstructions/0/itemListElement/1/text' },
      { text: 'Se garde deux jours.', pointer: '/recipeInstructions/1/text' },
    ]);
  });

  it('keeps a step name that only abbreviates its text, and reports one that says more', () => {
    const r = read(
      recipe({
        recipeInstructions: [
          { '@type': 'HowToStep', name: 'Préchauffer le four', text: 'Préchauffer le four à 180 °C.' },
          { '@type': 'HowToStep', name: 'La pâte', text: 'Mélanger la farine.' },
          { '@type': 'HowToStep', name: 'Cuire' },
        ],
      }),
    );

    expect(r.sections[0]?.steps.map((s) => s.text)).toEqual(['Préchauffer le four à 180 °C.', 'Mélanger la farine.', 'Cuire']);
    expect(r.losses).toEqual([{ what: 'step name "La pâte"', reason: 'stepName', location: { kind: 'pointer', pointer: '/recipeInstructions/1/name' } }]);
  });

  it('reports what an instruction holds that the reader cannot carry', () => {
    const r = read(
      recipe({
        recipeInstructions: [
          { '@type': 'HowToStep', text: 'Cuire.', image: 'https://example.com/s.jpg', url: 'https://example.com/#s1', position: 1 },
          { '@type': 'HowToSection', name: 'A', itemListElement: [{ '@type': 'HowToSection', name: 'B', itemListElement: ['Dorer.'] }] },
          42,
          { '@type': 'HowToStep' },
        ],
      }),
    );

    expect(r.sections.flatMap((s) => s.steps.map((step) => step.text))).toEqual(['Cuire.', 'Dorer.']);
    expect(r.losses).toEqual([
      { what: 'step image', reason: 'unmapped', location: { kind: 'pointer', pointer: '/recipeInstructions/0/image' } },
      { what: 'step url', reason: 'unmapped', location: { kind: 'pointer', pointer: '/recipeInstructions/0/url' } },
      { what: 'section name "B"', reason: 'nestedSection', location: { kind: 'pointer', pointer: '/recipeInstructions/1/itemListElement/0/name' } },
      { what: 'instruction 42', reason: 'unreadable', location: { kind: 'pointer', pointer: '/recipeInstructions/2' } },
      { what: 'instruction {"@type":"HowToStep"}', reason: 'unreadable', location: { kind: 'pointer', pointer: '/recipeInstructions/3' } },
    ]);
  });
});

describe('readJsonLd: what instruction nodes hold besides their text', () => {
  it('reports a step url, and a position the reading order does not carry', () => {
    const r = read(
      recipe({
        recipeInstructions: [
          { '@type': 'HowToStep', position: 1, text: 'Mélanger.', url: 'https://example.com/#etape-1' },
          { '@type': 'HowToStep', position: '2', text: 'Cuire.' },
          { '@type': 'HowToStep', position: 5, text: 'Servir.' },
        ],
      }),
    );

    expect(r.sections[0]?.steps.map((s) => s.text)).toEqual(['Mélanger.', 'Cuire.', 'Servir.']);
    expect(r.losses).toEqual([
      { what: 'step url', reason: 'unmapped', location: { kind: 'pointer', pointer: '/recipeInstructions/0/url' } },
      { what: 'step position 5', reason: 'position', location: { kind: 'pointer', pointer: '/recipeInstructions/2/position' } },
    ]);
  });

  it('reports the children a step text shadows, and a name its children do not start with', () => {
    const direction = (text: string) => ({ '@type': 'HowToDirection', text });
    const r = read(
      recipe({
        recipeInstructions: [
          // A summary text beside directions and a tip it does not say: they are not read.
          { '@type': 'HowToStep', text: 'Mélanger.', itemListElement: [direction('Ajouter les œufs.'), { '@type': 'HowToTip', text: 'Sans grumeaux.' }] },
          // The same text, but a child saying more (an image, nested steps): not redundant.
          { '@type': 'HowToStep', text: 'Cuire.', itemListElement: [{ '@type': 'HowToDirection', text: 'Cuire.', image: 'https://example.com/step.jpg' }] },
          { '@type': 'HowToStep', text: 'Cuire.', itemListElement: [{ '@type': 'HowToStep', text: 'Cuire.', itemListElement: ['Retourner à mi-cuisson.'] }] },
          // A text repeating its directions, in order: nothing is lost.
          { '@type': 'HowToStep', text: 'Battre les œufs. Ajouter le lait.', itemListElement: [direction('Battre les œufs.'), direction('Ajouter le lait.')] },
          // No text: the directions are read; a name that only starts them is carried, another is a loss.
          { '@type': 'HowToStep', name: 'Cuire', itemListElement: [direction('Cuire 2 minutes.')] },
          { '@type': 'HowToStep', name: 'Finition', itemListElement: [direction('Servir chaud.')] },
        ],
      }),
    );

    expect(r.sections[0]?.steps.map((s) => s.text)).toEqual(['Mélanger.', 'Cuire.', 'Cuire.', 'Battre les œufs. Ajouter le lait.', 'Cuire 2 minutes.', 'Servir chaud.']);
    expect(r.tips).toEqual([]);
    expect(r.losses).toEqual([
      expect.objectContaining({ reason: 'shadowedByText', location: { kind: 'pointer', pointer: '/recipeInstructions/0/itemListElement' } }),
      expect.objectContaining({ reason: 'shadowedByText', location: { kind: 'pointer', pointer: '/recipeInstructions/1/itemListElement' } }),
      expect.objectContaining({ reason: 'shadowedByText', location: { kind: 'pointer', pointer: '/recipeInstructions/2/itemListElement' } }),
      { what: 'step name "Finition"', reason: 'stepName', location: { kind: 'pointer', pointer: '/recipeInstructions/5/name' } },
    ]);
  });

  it('reports the properties of an author or an image node beyond the one it reads', () => {
    const r = read(
      recipe({
        author: { '@type': 'Person', '@id': '#ana', name: 'Ana', url: 'https://example.com/ana', sameAs: ['https://social.example/ana'] },
        image: { '@type': 'ImageObject', url: 'https://example.com/a.jpg', caption: 'La tarte', width: 800 },
        recipeInstructions: ['Cuire.'],
      }),
    );

    expect(r.authors).toEqual([{ text: 'Ana', pointer: '/author/name' }]);
    expect(r.images).toEqual([{ text: 'https://example.com/a.jpg', pointer: '/image/url' }]);
    expect(r.losses).toEqual([
      { what: 'author url', reason: 'unmapped', location: { kind: 'pointer', pointer: '/author/url' } },
      { what: 'author sameAs', reason: 'unmapped', location: { kind: 'pointer', pointer: '/author/sameAs' } },
      { what: 'image caption', reason: 'unmapped', location: { kind: 'pointer', pointer: '/image/caption' } },
      { what: 'image width', reason: 'unmapped', location: { kind: 'pointer', pointer: '/image/width' } },
    ]);
  });

  it('reports the type of an author that is not a Person, which Gram would publish as one (#100)', () => {
    const r = read(recipe({ author: [{ '@type': 'Organization', name: 'Carnet' }, { name: 'Ana' }, { '@type': 'schema:Person', name: 'Ben' }], recipeInstructions: ['Cuire.'] }));

    expect(r.authors.map((a) => a.text)).toEqual(['Carnet', 'Ana', 'Ben']);
    expect(r.losses).toEqual([{ what: 'author @type "Organization"', reason: 'type', location: { kind: 'pointer', pointer: '/author/0/@type' } }]);
  });

  it('reports the properties of a section and of a tip it does not read', () => {
    const r = read(
      recipe({
        recipeInstructions: [
          {
            '@type': 'HowToSection',
            name: 'Pâte',
            text: 'Une pâte brisée.',
            description: 'À préparer la veille.',
            image: 'https://example.com/pate.jpg',
            url: 'https://example.com/#pate',
            itemListElement: ['Pétrir.', { '@type': 'HowToTip', text: 'Ne pas trop travailler.', image: 'https://example.com/t.jpg' }],
          },
        ],
      }),
    );

    expect(r.losses).toEqual([
      { what: 'section text', reason: 'unmapped', location: { kind: 'pointer', pointer: '/recipeInstructions/0/text' } },
      { what: 'section description', reason: 'unmapped', location: { kind: 'pointer', pointer: '/recipeInstructions/0/description' } },
      { what: 'section image', reason: 'unmapped', location: { kind: 'pointer', pointer: '/recipeInstructions/0/image' } },
      { what: 'section url', reason: 'unmapped', location: { kind: 'pointer', pointer: '/recipeInstructions/0/url' } },
      { what: 'tip image', reason: 'unmapped', location: { kind: 'pointer', pointer: '/recipeInstructions/0/itemListElement/1/image' } },
    ]);
  });
});

describe('readJsonLd: recipe properties', () => {
  it('reads the ingredients, yields, durations and text properties with their pointers', () => {
    const r = read(
      recipe({
        recipeIngredient: ['200 g de farine', 3],
        recipeYield: ['6', '6 parts'],
        prepTime: 'PT20M',
        cookTime: 'PT1H',
        recipeCategory: 'Dessert',
        recipeCuisine: ['Française', 'Bretonne'],
        keywords: 'tarte, pommes',
        author: [{ '@type': 'Person', name: 'Ana' }, 'Ben'],
        image: [{ '@type': 'ImageObject', url: 'https://example.com/a.jpg' }, 'https://example.com/b.jpg'],
        datePublished: '2026-12-06',
        inLanguage: 'fr',
      }),
    );

    expect(r.ingredients).toEqual([{ text: '200 g de farine', pointer: '/recipeIngredient/0' }]);
    expect(r.yields).toEqual([
      { text: '6', pointer: '/recipeYield/0' },
      { text: '6 parts', pointer: '/recipeYield/1' },
    ]);
    expect(r.durations).toEqual({ prepTime: { text: 'PT20M', pointer: '/prepTime' }, cookTime: { text: 'PT1H', pointer: '/cookTime' } });
    expect(r.category).toEqual([{ text: 'Dessert', pointer: '/recipeCategory' }]);
    expect(r.cuisine.map((c) => c.text)).toEqual(['Française', 'Bretonne']);
    expect(r.keywords.map((c) => c.text)).toEqual(['tarte, pommes']);
    expect(r.authors).toEqual([
      { text: 'Ana', pointer: '/author/0/name' },
      { text: 'Ben', pointer: '/author/1' },
    ]);
    expect(r.images).toEqual([
      { text: 'https://example.com/a.jpg', pointer: '/image/0/url' },
      { text: 'https://example.com/b.jpg', pointer: '/image/1' },
    ]);
    expect(r.datePublished).toEqual({ text: '2026-12-06', pointer: '/datePublished' });
    expect(r.inLanguage?.text).toBe('fr');
    expect(r.losses).toEqual([{ what: 'ingredient 3', reason: 'unreadable', location: { kind: 'pointer', pointer: '/recipeIngredient/1' } }]);
  });

  it('reads a numeric yield as written, and reports the properties it does not map', () => {
    const r = read(recipe({ recipeYield: 4, nutrition: { calories: '200 kcal' }, aggregateRating: { ratingValue: 5 }, 'a/b': 1 }));

    expect(r.yields).toEqual([{ text: '4', pointer: '/recipeYield' }]);
    expect(r.losses).toEqual([
      { what: 'property nutrition', reason: 'unmapped', location: { kind: 'pointer', pointer: '/nutrition' } },
      { what: 'property aggregateRating', reason: 'unmapped', location: { kind: 'pointer', pointer: '/aggregateRating' } },
      { what: 'property a/b', reason: 'unmapped', location: { kind: 'pointer', pointer: '/a~1b' } },
    ]);
  });
});
