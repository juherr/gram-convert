import { describe, expect, it } from 'vitest';
import { runToolchain } from '@gram-convert/core';
import { unsafeInGram } from '@gram-convert/import-core';

describe('unsafeInGram', () => {
  it('refuses any "|", which Gram reads only between alternative ingredients', () => {
    for (const text of ['Mélanger | servir.', 'Mélanger|servir.', 'Ratio 1|2.', '| Servir.', 'Servir. |']) {
      expect(runToolchain(`${text}\n`).parseError).not.toBeNull();
      expect(unsafeInGram(text)).toBe(true);
    }
    expect(unsafeInGram('Mélanger puis servir.')).toBe(false);
  });
});
