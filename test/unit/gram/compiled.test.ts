import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { compiledAmount, compiledTimers, ingredientToken, stepsOf } from '../../../src/core/compiled.js';
import { runToolchain, type Compiled } from '../../../src/core/toolchain.js';

const compile = (source: string): Compiled => {
  const { compiled, parseError } = runToolchain(source);
  if (!compiled) throw new Error(`fixture does not compile: ${parseError}`);
  return compiled;
};

/** Every ingredient token of the recipe, in reading order. */
const ingredientsOf = (source: string) =>
  compile(source).sections.flatMap((section) =>
    stepsOf(section).flatMap((step) =>
      step.content.flatMap((t) => {
        const u = ingredientToken(t, section);
        return u ? [u] : [];
      }),
    ),
  );

describe('ingredientToken', () => {
  it('reads an ingredient, never a piece of cookware sharing its id', () => {
    // In Gram 1.7 neither mention carries a `type`: only the section's cookware tells them apart.
    const tokens = ingredientsOf('Heat @pan{1} in a #pan{}.\n');
    expect(tokens.map((u) => [u.id, u.qty])).toEqual([['pan', 1]]);
  });

  it('leaves out cookware, alternatives, intermediate references and other tokens', () => {
    const tokens = ingredientsOf(
      [
        'Mix @flour{200 g} in a #bowl{}, with @butter{10 g}|@oil{1 tbsp}. ->&dough',
        '',
        'Add &dough{100 g}, bake ~{13 minutes} at ^{180°C} until ={golden}.',
        '',
      ].join('\n'),
    );
    expect(tokens.map((u) => u.id)).toEqual(['flour']);
  });

  it('reads the quantity, unit, preparation note, alias and the `@&` reference', () => {
    const [first, second] = ingredientsOf('Melt @butter{50 g}(soft), then add @&butter:beurre{20 g}.\n');
    expect(first).toEqual({ id: 'butter', qty: 50, unit: 'g', note: 'soft', alias: null, reference: false });
    expect(second).toEqual({ id: 'butter', qty: 20, unit: 'g', note: null, alias: 'beurre', reference: true });
  });
});

describe('compiledAmount', () => {
  const amountOf = (quantity: string) => compiledAmount(ingredientsOf(`Add @sugar{${quantity}}.\n`)[0]?.qty);

  it('reads a number, a fraction and a range as their bounds', () => {
    expect(amountOf('2 g')).toEqual({ min: 2, max: 2 });
    expect(amountOf('1/2 cup')).toEqual({ min: 0.5, max: 0.5 });
    expect(amountOf('5-10 g')).toEqual({ min: 5, max: 10 });
  });

  it('reads a missing quantity as null and any other one as text', () => {
    expect(amountOf('')).toBeNull();
    expect(compiledAmount(undefined)).toBeNull();
    expect(compiledAmount('a few')).toBe('text');
  });
});

describe('compiledTimers', () => {
  it('reads each timer with a duration, with the text around it', () => {
    const timers = compiledTimers(compile('Rest ~{10 minutes}, then bake.\n'));
    expect(timers).toEqual([{ raw: '10 minutes', minutes: 10, before: 'Rest ', after: ', then bake.' }]);
  });
});

describe('reading the compiled model', () => {
  // #20: the model is read through Gram's published types, never through a type assertion.
  it.each(['src/core/compiled.ts', 'src/import/core/step-text.ts'])('%s holds no type assertion', (file) => {
    const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(code).not.toMatch(/\bas\s+(?:\{|unknown\b|[A-Z]\w*)|<[A-Z]\w*>\s*\w/);
  });
});
