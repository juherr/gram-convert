/**
 * What the ingredient line parser could not read with certainty reaches the result of the
 * unstructured entry points as located `info` diagnostics, in both languages: the line stays as
 * the draft wrote it, and neither status changes.
 */
import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { en } from '../../../packages/import-core/src/language/en/index.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { importHtml } from '../../../packages/import-html/src/import.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { importText } from '../../../packages/import-text/src/import.js';
import { segmentPost, sourceIndex } from '../../../packages/import-text/src/segment.js';

const html = (heading: string, items: string[], steps: string[]) =>
  [`<p>${heading}</p>`, '<ul>', ...items.map((i) => `<li>${i}</li>`), '</ul>', ...steps.map((s) => `<p>${s}</p>`)].join('\n');

const infos = (result: ReturnType<typeof importHtml>) => result.diagnostics.filter((d) => d.severity === 'info');

describe('ingredient line issues in ImportResult', () => {
  const source = html('Ingredients:', ['2 tbsp parsley, basil and chives', '200 g flour', 'salt'], ['Chop the parsley, basil and chives.', 'Add the flour and the salt.']);
  const lines = htmlToLines(source);
  const result = importHtml(source, { language: en });

  it('reports each issue of a list line, located on that line', () => {
    const list = lines.findIndex((l) => l.text === '2 tbsp parsley, basil and chives');
    const salt = lines.findIndex((l) => l.text === 'salt');
    expect(infos(result)).toEqual([
      { code: 'ingredient-possible-list', severity: 'info', message: 'ingredient line needs review (possible-list): 2 tbsp parsley, basil and chives', location: { kind: 'line', index: list } },
      { code: 'ingredient-no-quantity', severity: 'info', message: 'ingredient line needs review (no-quantity): salt', location: { kind: 'line', index: salt } },
    ]);
  });

  it('changes neither status nor the Gram text', () => {
    if (result.status !== 'converted') throw new Error('not converted');
    expect([result.validity, result.fidelity]).toEqual(['valid', 'faithful']);
    expect(result.gram).toContain('@parsley, basil and chives{2 tbsp}');
    expect(result.review.diagnostics).toEqual([]);
  });

  it('gives the same diagnostics through importText, and in French', () => {
    expect(importText(lines, { language: en }, 'html').diagnostics).toEqual(result.diagnostics);
    const fr_ = importHtml(html('Ingrédients :', ['1 oignon, 2 échalotes', '200 g de farine'], ['Émincez l’oignon et les échalotes.', 'Ajoutez la farine.']), { language: fr });
    expect(infos(fr_).map((d) => d.code)).toEqual(['ingredient-possible-list']);
  });

  it('locates a line typed with a bullet on the input line, bullet included', () => {
    const typed = htmlToLines('Ingredients:\n- 200 g flour\n- salt\n\nAdd the flour and the salt.');
    const located = importText(typed, { language: en }).diagnostics.filter((d) => d.severity === 'info');
    expect(located.map((d) => [d.message, d.location])).toEqual([
      ['ingredient line needs review (no-quantity): salt', { kind: 'line', index: typed.findIndex((l) => l.text === '- salt') }],
    ]);
    expect(typed.findIndex((l) => l.text === '- salt')).toBeGreaterThan(0);
  });

  it('locates the list line of a glued heading on the input line that holds both', () => {
    const glued = htmlToLines('<p>Ingredients:- salt</p>\n<p>- 200 g flour</p>\n<p>Add the flour and the salt.</p>');
    const located = importText(glued, { language: en }).diagnostics.filter((d) => d.severity === 'info');
    expect(located.map((d) => [d.message, d.location])).toEqual([['ingredient line needs review (no-quantity): salt', { kind: 'line', index: 0 }]]);
    expect(glued[0]?.text).toBe('Ingredients:- salt');
  });

  it('locates lines that are not the objects htmlToLines returned, by their position', () => {
    const typed = htmlToLines('Ingredients:\n- salt\n- 200 g flour\n\nAdd the flour and the salt.');
    const copies = typed.map((l) => ({ ...l }));
    const located = importText(copies, { language: en }).diagnostics.filter((d) => d.severity === 'info');
    expect(located.map((d) => d.location)).toEqual([{ kind: 'line', index: 1 }]);
  });

  it.each([
    ...readdirSync('test/fixtures/html').map((f) => [`test/fixtures/html/${f}`, fr] as const),
    ...readdirSync('test/fixtures/en')
      .filter((f) => f.endsWith('.html'))
      .map((f) => [`test/fixtures/en/${f}`, en] as const),
  ])('locates every issue of %s on an input line holding its text', (file, language) => {
    const source = readFileSync(file, 'utf8');
    const lines = htmlToLines(source);
    for (const d of infos(importHtml(source, { language }))) {
      if (d.location?.kind !== 'line') throw new Error(`unlocated: ${d.message}`);
      const text = d.message.replace(/^ingredient line needs review \([^)]*\): /, '');
      expect(lines[d.location.index]?.text, d.message).toContain(text);
    }
  });

  it('locates each occurrence of a line object given twice on its own position', () => {
    const lines = htmlToLines(html('Ingredients:', ['salt', '200 g flour'], ['Add the flour and the salt.']));
    const salt = lines.find((l) => l.text === 'salt');
    if (!salt) throw new Error('fixture');
    const twice = [...lines.slice(0, 3), salt, ...lines.slice(3)];
    const located = importText(twice, { language: en }).diagnostics.filter((d) => d.severity === 'info');
    expect(located.map((d) => d.location)).toEqual([
      { kind: 'line', index: 1 },
      { kind: 'line', index: 3 },
    ]);
  });

  it('keeps the positions of a segmentation when the same lines are segmented again in another order', () => {
    const lines = htmlToLines(html('Ingredients:', ['salt', '200 g flour'], ['Add the flour and the salt.']));
    const first = segmentPost(lines, en);
    segmentPost([...lines].reverse(), en);
    const group = first.groups[0];
    if (!group?.heading) throw new Error('fixture');
    expect([group.heading, ...group.ingredients, ...group.body].map(sourceIndex)).toEqual([0, 1, 2, 3]);
  });

  it('refuses to locate a line segmentPost did not hand out', () => {
    expect(() => sourceIndex(htmlToLines('salt')[0]!)).toThrow(/not handed out by segmentPost/);
  });

  it('reports nothing for lines read with certainty', () => {
    const plain = importHtml(html('Ingredients:', ['200 g flour', '2 eggs'], ['Mix the flour and the eggs.']), { language: en });
    expect(infos(plain)).toEqual([]);
  });
});
