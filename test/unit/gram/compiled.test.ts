import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { compiledAmount, compiledTimers, ingredientToken, stepsOf } from '../../../packages/core/src/compiled.js';
import { runToolchain, type Compiled } from '../../../packages/core/src/toolchain.js';
import { typeAssertions } from '../../support/type-assertions.js';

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

describe('typeAssertions', () => {
  it('finds every type assertion, `any`, `never` and `unknown` included', () => {
    const source = '// é…\nconst a = x as any;\nconst b = y as never;\nconst c = <T>z;\nconst d = w!;\nconst e = v as unknown as T;\n';
    expect(typeAssertions(source)).toEqual(['x as any', 'y as never', '<T>z', 'w!', 'v as unknown as T', 'v as unknown']);
  });

  it('allows `as const` and `satisfies`, and never reads comments or strings as code', () => {
    const source = "const a = ['é'] as const;\nconst b = {} satisfies object;\n// x as Foo\nconst c = 'y as Bar';\n";
    expect(typeAssertions(source)).toEqual([]);
  });
});

describe('reading the compiled model', () => {
  // #20: the model is read through Gram's published types, never through a type assertion.
  it.each([
    'packages/core/src/compiled.ts',
    'packages/core/src/compose.ts',
    'packages/import-core/src/step-text.ts',
    'packages/export-schema-org/src/schema-org.ts',
    'packages/export-schema-org/src/meta.ts',
    'packages/export-schema-org/src/adapter.ts',
    'packages/gram-convert/src/main.ts',
    'packages/import-jsonld/src/read.ts',
    'packages/import-jsonld/src/date.ts',
    'packages/import-jsonld/src/map.ts',
    'packages/import-jsonld/src/fidelity.ts',
    'packages/import-jsonld/src/import.ts',
    'packages/import-jsonld/src/adapter.ts',
  ])('%s holds no type assertion', (file) => {
    expect(typeAssertions(readFileSync(file, 'utf8'))).toEqual([]);
  });
});
