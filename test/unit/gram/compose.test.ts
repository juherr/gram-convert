import { createMemoryHost } from '@gram-lang/modules';
import { describe, expect, it } from 'vitest';
import { composeRecipe } from '@wordpress-to-gram/core';

const recipe = [
  '---',
  'title: Tarte',
  '---',
  '@use "./_pate.gram" as &pate',
  '',
  '## Garniture',
  '',
  'Étaler &pate{} et ajouter @pommes{3}.',
  '',
].join('\n');
const pate = ['---', 'title: Pâte', '---', '## Pâte ->&pate', '', 'Mélanger @farine{200 g} et @beurre{100 g}.', ''].join('\n');

describe('composeRecipe', () => {
  it('composes a recipe with its @use modules, as the Gram CLI does', async () => {
    const result = await composeRecipe('/r/tarte.gram', createMemoryHost({ '/r/tarte.gram': recipe, '/r/_pate.gram': pate }));

    expect(result.status).toBe('composed');
    if (result.status !== 'composed') return;
    expect(result.recipe.title).toBe('Tarte');
    expect(result.recipe.modules?.map((m) => [m.binding, m.uri])).toEqual([['pate', '/r/_pate.gram']]);
    expect(result.recipe.shopping_list.map((item) => item.name)).toEqual(expect.arrayContaining(['farine', 'beurre', 'pommes']));
  });

  it('composes a recipe without @use as a one-module composition', async () => {
    const result = await composeRecipe('/r/pate.gram', createMemoryHost({ '/r/pate.gram': pate }));

    expect(result).toMatchObject({ status: 'composed', diagnostics: [] });
    if (result.status === 'composed') expect(result.recipe.modules ?? []).toEqual([]);
  });

  it('fails on a missing @use module, located at the import', async () => {
    const result = await composeRecipe('/r/tarte.gram', createMemoryHost({ '/r/tarte.gram': recipe }));

    expect(result.status).toBe('failed');
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: 'MODULE_NOT_FOUND', location: expect.objectContaining({ kind: 'gram', uri: '/r/tarte.gram' }) }),
    ]);
  });

  it('fails on a missing or unparsable entry', async () => {
    const missing = await composeRecipe('/r/none.gram', createMemoryHost({}));
    const broken = await composeRecipe('/r/bad.gram', createMemoryHost({ '/r/bad.gram': 'Mix @x{' }));

    expect(missing).toMatchObject({ status: 'failed', diagnostics: [{ code: 'MODULE_NOT_FOUND' }] });
    expect(broken).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'MODULE_PARSE_ERROR', location: { kind: 'gram', uri: '/r/bad.gram', line: 1, column: 7 } }],
    });
  });

  it('keeps the compilation warnings of a composed recipe, with their severity', async () => {
    const result = await composeRecipe('/r/a.gram', createMemoryHost({ '/r/a.gram': 'Cuire ~{5 blah}.\n' }));

    expect(result.status).toBe('composed');
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics.every((d) => ['error', 'warning', 'info'].includes(d.severity))).toBe(true);
  });
});

describe('composeRecipe fatality policy', () => {
  it('fails on an error-level diagnostic of the compilation (Gram gives this one no position)', async () => {
    const result = await composeRecipe('/r/a.gram', createMemoryHost({ '/r/a.gram': 'Étaler &pate{} et ajouter @pommes{3}.\n' }));

    expect(result).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'UNDEFINED_REFERENCE', severity: 'error', message: expect.stringContaining('&pate') }],
    });
    expect(result).not.toHaveProperty('recipe');
  });

  it('keeps a recipe with warnings only composed', async () => {
    const result = await composeRecipe('/r/a.gram', createMemoryHost({ '/r/a.gram': 'Cuire ~{5 blah}.\n' }));

    expect(result.status).toBe('composed');
    expect(result.diagnostics.map((d) => d.severity)).not.toContain('error');
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });
});
