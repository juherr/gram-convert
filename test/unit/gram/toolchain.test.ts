import { describe, expect, it } from 'vitest';

import { runToolchain } from '../../../packages/core/src/toolchain.js';

describe('runToolchain', () => {
  it('compiles a formatted document without diagnostics', () => {
    const source = 'Mix @flour{200 g} with @eggs{2} in a #bowl{}.\n\nBake.\n';
    const result = runToolchain(source);
    expect(result.parseError).toBeNull();
    expect(result.compiled?.registry.ingredients).toBeDefined();
    expect(result.warnings).toEqual([]);
    expect(result.formatted).toBe(true);
    expect(result.formattedContent).toBe(source);
  });

  it('reports a document that the official formatter would change, with its formatted form', () => {
    const result = runToolchain('Mix @flour{200 g}.   \n\n\n\nBake.');
    expect(result.parseError).toBeNull();
    expect(result.formatted).toBe(false);
    expect(result.formattedContent).toBe('Mix @flour{200 g}.\n\nBake.\n');
  });

  it('returns a parse error as data instead of throwing', () => {
    const result = runToolchain('Mix @flour{200 g\n');
    expect(result.compiled).toBeNull();
    expect(result.parseError).toMatch(/flour/);
    expect(result.warnings).toEqual([]);
  });

  it('maps compile warnings to code, message and item', () => {
    const result = runToolchain('Wait ~{} then ~{x}.\n');
    expect(result.parseError).toBeNull();
    expect(result.warnings.map((w) => [w.code, w.item])).toEqual([
      ['MISSING_UNIT', 'Timer'],
      ['INVALID_DURATION', 'Timer'],
    ]);
    expect(result.warnings.every((w) => w.message.length > 0)).toBe(true);
  });
});
