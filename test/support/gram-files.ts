import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMemoryHost } from '@gram-lang/modules';
import { resolveProjectPath } from '@gram-lang/modules/node';
import { composeRecipe, type ComposedCompilationResult, type ModuleHost } from '@wordpress-to-gram/core';

/** A filesystem host confined to `root`, as astro-gram's tests compile their fixtures. */
export function fixtureHost(root: string): ModuleHost {
  return {
    resolve: (specifier, fromUri) => resolveProjectPath(specifier, fromUri, root),
    read: (uri) => readFileSync(uri, 'utf8'),
  };
}

/** The composed recipe `file` of the fixture project `dir`; a recipe that does not compose fails the test. */
export async function loadRecipe(dir: string, file: string): Promise<ComposedCompilationResult> {
  const result = await composeRecipe(join(dir, file), fixtureHost(dir));
  if (result.status !== 'composed') throw new Error(`${file}: ${JSON.stringify(result.diagnostics)}`);
  return result.recipe;
}

/** The composed recipe of one Gram source with no `@use`; a recipe that does not compose fails the test. */
export async function composeSource(source: string): Promise<ComposedCompilationResult> {
  const result = await composeRecipe('/recipe.gram', createMemoryHost({ '/recipe.gram': source }));
  if (result.status !== 'composed') throw new Error(JSON.stringify(result.diagnostics));
  return result.recipe;
}
