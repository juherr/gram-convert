import { describe, expect, it } from 'vitest';

import { safeSlug } from '../../packages/wordpress/src/paths.js';

describe('safeSlug', () => {
  it('accepts WordPress-style slugs', () => {
    expect(safeSlug('lemon-tart')).toBe('lemon-tart');
    expect(safeSlug('soup-2')).toBe('soup-2');
  });

  it.each(['../etc', 'a/b', '.hidden', '', 'Lemon', 'a--b', 'caf%C3%A9', 'a\\b'])('rejects %j', (slug) => {
    expect(() => safeSlug(slug)).toThrow(/Unsafe/);
  });
});
