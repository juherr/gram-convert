import { describe, expect, it } from 'vitest';

import { emptyReview } from '../../../src/review/review.js';

describe('emptyReview', () => {
  it('starts a review with the slug and no recorded deviation', () => {
    expect(emptyReview('plain-cake')).toEqual({
      slug: 'plain-cake',
      method: '',
      rewrites: [],
      interpretations: [],
      additions: [],
      ingredientIds: {},
      ingredientQuantities: {},
      ingredientNotes: {},
      extraIngredients: [],
      movedToArticle: [],
      dropped: [],
      acceptedWarnings: [],
      sourceIssues: [],
      losses: [],
    });
  });

  it('returns a fresh object on every call', () => {
    const a = emptyReview('a');
    a.losses.push('lost');
    expect(emptyReview('a').losses).toEqual([]);
  });
});
