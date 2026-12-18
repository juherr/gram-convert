import { describe, expect, it } from 'vitest';

import { readingOrder, tokenText } from '../../../packages/import-core/src/step-text.js';
import { runToolchain, type Compiled } from '../../../packages/core/src/toolchain.js';

const compile = (source: string): Compiled => {
  const { compiled, parseError } = runToolchain(source);
  if (!compiled) throw new Error(`fixture does not compile: ${parseError}`);
  return compiled;
};

/** The kitchen drops or adds spaces around tokens: compare texts whitespace-insensitively. */
const squash = (text: string) => text.replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1').trim();

const recipe = [
  '## dough',
  '',
  'Mix @flour{200 g} with @eggs{2} in a #bowl{}.',
  '',
  '// rest it',
  '',
  'Rest for ~{10 minutes} then bake at ^{180°C}. // keep an eye on it',
  '',
  '## topping',
  '',
  'Serve with @custard:vanilla custard{} until ={golden}.',
  '',
].join('\n');

describe('readingOrder', () => {
  const items = readingOrder(compile(recipe));

  it('lists steps and comments in document order with their section', () => {
    expect(items.map((i) => [i.section, i.kind])).toEqual([
      ['dough', 'step'],
      ['dough', 'comment'],
      ['dough', 'step'],
      ['dough', 'comment'],
      ['topping', 'step'],
    ]);
  });

  it('reads ingredients, cookware, timers, temperatures and checkpoints as plain text', () => {
    expect(items.filter((i) => i.kind === 'step').map((i) => squash(i.text))).toEqual([
      'Mix flour with eggs in a bowl.',
      'Rest for 10 minutes then bake at 180°C.',
      'Serve with vanilla custard until golden.',
    ]);
  });

  it('keeps line comments and trailing step comments as comment items', () => {
    expect(items.filter((i) => i.kind === 'comment').map((i) => i.text)).toEqual(['rest it', 'keep an eye on it']);
  });

  it('gives null, never undefined, as the section of an untitled section', () => {
    const untitled = readingOrder(compile('Mix @flour{200 g}. // gently\n'));
    expect(untitled.map((i) => [i.section, i.kind])).toEqual([
      [null, 'step'],
      [null, 'comment'],
    ]);
  });
});

describe('tokenText', () => {
  it('returns a text token unchanged', () => {
    const compiled = compile('Mix @flour{200 g}.\n');
    expect(tokenText('Mix ', compiled)).toBe('Mix ');
  });

  it('shows the alias of an ingredient when one is given, else its name', () => {
    const compiled = compile('Add @custard:vanilla custard{} and @sugar{10 g}.\n');
    const step = compiled.sections[0]?.steps[0];
    if (step?.type !== 'step') throw new Error('expected a step');
    const texts = step.content.filter((t) => typeof t !== 'string').map((t) => tokenText(t, compiled));
    expect(texts).toEqual(['vanilla custard', 'sugar']);
  });

  it('shows every other kind of token as a cook reads it', () => {
    const compiled = compile(
      [
        'Mix @flour{200 g} in a #large bowl{}, with @butter{10 g}|@oil{1 tbsp}. ->&dough',
        '',
        'Add &dough{100 g}, bake ~{13 minutes} at ^{180°C} until ={golden}. // watch it',
        '',
      ].join('\n'),
    );
    const texts = compiled.sections.flatMap((s) =>
      s.steps.flatMap((step) => (step.type === 'step' ? step.content.filter((t) => typeof t !== 'string') : [])),
    );
    expect(texts.map((t) => tokenText(t, compiled))).toEqual([
      'flour', // an ingredient: its registry name
      'large bowl', // a piece of cookware: its registry name
      '', // an alternative group shows none of its options
      'dough', // a declaration of an intermediate
      'dough', // a reference to that intermediate
      '13 minutes', // a timer, as written
      '180°C', // a temperature, as written
      'golden', // a checkpoint: the state to reach
      '', // an inline comment
    ]);
  });

});
