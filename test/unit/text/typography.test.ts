import { describe, expect, it } from 'vitest';

import { normalizeTypography } from '../../../packages/import-core/src/text/typography.js';

describe('normalizeTypography', () => {
  it('turns a no-break space into a space', () => {
    expect(normalizeTypography('250 g')).toBe('250 g');
  });

  it('turns a narrow no-break space into a space', () => {
    expect(normalizeTypography('Ingredients :')).toBe('Ingredients :');
  });

  it('turns a typographic apostrophe into an ASCII one', () => {
    expect(normalizeTypography('d’huile')).toBe("d'huile");
  });

  it('replaces every occurrence', () => {
    expect(normalizeTypography('1 l d’eau ; 2 g d’or')).toBe("1 l d'eau ; 2 g d'or");
  });

  it('leaves other text unchanged', () => {
    expect(normalizeTypography("plain text, d'accord")).toBe("plain text, d'accord");
  });
});
