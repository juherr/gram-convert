import { describe, expect, it } from 'vitest';

import { withinOneEdit } from '../../../packages/import-core/src/text/edit-distance.js';

describe('withinOneEdit', () => {
  it.each([
    ['farine', 'farines', true],
    ['sel', 'sol', true],
    ['sucre', 'sucres', true],
    ['beurre', 'berre', true],
    ['lait', 'miel', false],
    ['', 'a', true],
    ['abc', 'abc', true],
    ['abc', 'a', false],
  ])('withinOneEdit(%j, %j) is %s', (a, b, expected) => {
    expect(withinOneEdit(a, b)).toBe(expected);
    expect(withinOneEdit(b, a)).toBe(expected);
  });
});
