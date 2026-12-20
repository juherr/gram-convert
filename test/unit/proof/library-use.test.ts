/**
 * The library integration path of README "Library use", run as written: an import adapter, then
 * the composed recipe, then the Schema.org export, with no CLI and no WordPress package.
 */
import { createMemoryHost } from '@gram-lang/modules';
import { composeRecipe } from '@wordpress-to-gram/core';
import { exportSchemaOrgRecipe } from '@wordpress-to-gram/export-schema-org';
import { languagePack } from '@wordpress-to-gram/import-core';
import { importHtml } from '@wordpress-to-gram/import-html';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('imports, composes and exports through the libraries, as README "Library use" shows', async () => {
  const html = readFileSync('test/fixtures/proof/en/cake.html', 'utf8');

  // README "Library use", from here
  const imported = importHtml(html, { language: languagePack('en') });
  if (imported.status !== 'converted') throw new Error(JSON.stringify(imported.diagnostics));
  if (imported.fidelity !== 'faithful') throw new Error(`unfaithful: ${JSON.stringify(imported.diagnostics)}`);

  const composed = await composeRecipe('/cake.gram', createMemoryHost({ '/cake.gram': imported.gram }));
  if (composed.status !== 'composed') throw new Error(JSON.stringify(composed.diagnostics));

  const exported = exportSchemaOrgRecipe(composed.recipe, { url: 'https://example.com/cake/' });
  if (exported.status !== 'exported') throw new Error(JSON.stringify(exported.diagnostics));
  // to here

  expect(exported.value).toMatchObject({ '@type': 'Recipe', url: 'https://example.com/cake/', inLanguage: 'en' });
  expect([imported.validity, imported.fidelity, exported.losses]).toEqual(['valid', 'faithful', []]);
});

it('shows in README "Library use" the code this test runs', () => {
  const source = readFileSync('test/unit/proof/library-use.test.ts', 'utf8');
  const tested = /\/\/ README "Library use", from here\n([\s\S]*?)\n {2}\/\/ to here/.exec(source)?.[1];
  const readme = /### Library use\n[\s\S]*?```ts\n([\s\S]*?)\n```/.exec(readFileSync('README.md', 'utf8'))?.[1];
  expect(tested?.replace(/^ {2}/gm, '')).toBe(readme);
});
