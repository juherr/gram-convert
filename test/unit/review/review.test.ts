import { describe, expect, it } from 'vitest';

import { emptyReview, retainedDiagnostics } from '../../../packages/import-core/src/review.js';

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
      diagnostics: [],
    });
  });

  it('returns a fresh object on every call', () => {
    const a = emptyReview('a');
    a.losses.push('lost');
    expect(emptyReview('a').losses).toEqual([]);
  });
});

describe('retainedDiagnostics', () => {
  const review = (diagnostics: unknown) => ({ ...emptyReview('plain-cake'), diagnostics });

  it('reads a list of open and resolved diagnostics, in their order', () => {
    expect(
      retainedDiagnostics(
        review([
          { code: 'trailing-text-ambiguous', detail: 'method line 9 of 9' },
          { code: 'list-in-steps', detail: 'list of 2 lines', resolution: 'these are steps' },
          { code: 'list-kind-ambiguous', detail: 'line 3', resolution: '' },
          { code: 'list-without-heading', detail: 'line 1', resolution: '   ' },
        ]),
      ),
    ).toEqual({
      status: 'recorded',
      open: [
        { code: 'trailing-text-ambiguous', detail: 'method line 9 of 9' },
        { code: 'list-kind-ambiguous', detail: 'line 3' },
        { code: 'list-without-heading', detail: 'line 1' },
      ],
      resolved: [{ code: 'list-in-steps', detail: 'list of 2 lines', resolution: 'these are steps' }],
    });
  });

  it('reads an empty list as no diagnostic at all', () => {
    expect(retainedDiagnostics(review([]))).toEqual({ status: 'recorded', open: [], resolved: [] });
  });

  it('reads a review without the field, or no review, as recording none', () => {
    const { diagnostics: _none, ...older } = emptyReview('plain-cake');
    expect(retainedDiagnostics(older)).toEqual({ status: 'missing' });
    expect(retainedDiagnostics(null)).toEqual({ status: 'missing' });
  });

  it.each([
    ['a value that is not a list', { code: 'list-in-steps', detail: 'x' }],
    ['an entry that is not an object', [{ code: 'list-in-steps', detail: 'x' }, 'list-in-steps']],
    ['an entry without a code', [{ detail: 'x' }]],
    ['an entry without a detail', [{ code: 'list-in-steps' }]],
    ['an entry whose code is not a string', [{ code: 7, detail: 'x' }]],
    ['an entry whose code is no diagnostic of the generator', [{ code: 'no-ingredient-group', detail: 'x' }]],
    ['an entry whose resolution is not a string', [{ code: 'list-in-steps', detail: 'x', resolution: true }]],
    ['an entry whose resolution is null', [{ code: 'list-in-steps', detail: 'x', resolution: null }]],
  ])('reads %s as an unreadable list, dropping no entry silently', (_, diagnostics) => {
    expect(retainedDiagnostics(review(diagnostics))).toEqual({ status: 'unreadable' });
  });
});
