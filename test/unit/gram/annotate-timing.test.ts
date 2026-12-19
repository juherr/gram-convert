import { describe, expect, it } from 'vitest';

import { annotateDurations, annotateTemperatures } from '../../../packages/import-core/src/annotate.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';

describe('annotateTemperatures', () => {
  it('adds the Celsius unit to a bare degree value and reports the rewrite', () => {
    const result = annotateTemperatures('cuire à 180°');
    expect(result.text).toBe('cuire à ^{180°C}');
    expect(result.rewrites).toStrictEqual([{ from: '180°', to: '180°C' }]);
  });

  it('annotates a temperature written with its unit without a rewrite', () => {
    const result = annotateTemperatures('180 °C');
    expect(result.text).toBe('^{180°C}');
    expect(result.rewrites).toStrictEqual([]);
  });

  it('keeps the space after a temperature written with a no-break space', () => {
    const result = annotateTemperatures('four à 165 °C puis attendre');
    expect(result.text).toBe('four à ^{165°C} puis attendre');
  });
});

describe('annotateDurations', () => {
  it('gives a passive timer in the source format on a cooking step', () => {
    const result = annotateDurations('cuire 30 minutes', fr);
    expect(result).toStrictEqual({ text: 'cuire ~_{30 minutes}', rewrites: [], untimed: [] });
  });

  it('gives an active timer on a step the cook attends', () => {
    expect(annotateDurations('fouetter 5 min', fr).text).toBe('fouetter ~{5 min}');
  });

  it('turns a range word into a dash and names the word it replaced', () => {
    const result = annotateDurations('cuire 10 à 15 minutes', fr);
    expect(result.text).toBe('cuire ~_{10-15 minutes}');
    expect(result.rewrites).toStrictEqual([
      { from: '10 à 15 minutes', to: '10-15 minutes', rangeWord: 'à' },
    ]);
  });

  it('reads an alternative between two numbers as a range, as the source does', () => {
    const result = annotateDurations('cuire 10 ou 15 minutes selon le four', fr);
    expect(result.text).toBe('cuire ~_{10-15 minutes} selon le four');
    expect(result.rewrites).toStrictEqual([
      { from: '10 ou 15 minutes', to: '10-15 minutes', rangeWord: 'ou' },
    ]);
    expect(result.untimed).toStrictEqual([]);
  });

  it('keeps an alternative between two full durations untimed', () => {
    const result = annotateDurations('cuire les panais 25 min, ou plutôt 35 min', fr);
    expect(result.text).toBe('cuire les panais ~_{25 min}, ou plutôt 35 min');
    expect(result.untimed).toStrictEqual(['35 min']);
  });

  it('times an hour-and-minutes range whole, changing only the range word', () => {
    const result = annotateDurations('1h30 à 2 heures', fr);
    expect(result.text).toBe('~{1h30-2 heures}');
    expect(result.rewrites).toStrictEqual([
      { from: '1h30 à 2 heures', to: '1h30-2 heures', rangeWord: 'à' },
    ]);
  });

  it('keeps a duration in an aside on a timed one untimed', () => {
    const result = annotateDurations('cuire 20 min (ou 26 min avec du fenugrec)', fr);
    expect(result.text).toBe('cuire ~_{20 min} (ou 26 min avec du fenugrec)');
    expect(result.untimed).toStrictEqual(['26 min']);
  });

  it('changes only the range word between durations with mixed units', () => {
    const result = annotateDurations('laisser mariner le yuzu 40 min à 1 h', fr);
    expect(result.text).toBe('laisser mariner le yuzu ~_{40 min-1 h}');
    expect(result.rewrites).toStrictEqual([
      { from: '40 min à 1 h', to: '40 min-1 h', rangeWord: 'à' },
    ]);
  });

  it('leaves a dash range as written, without a rewrite', () => {
    const result = annotateDurations('griller le sumac 3 - 4 min', fr);
    expect(result.text).toBe('griller le sumac ~_{3 - 4 min}');
    expect(result.rewrites).toStrictEqual([]);
  });

  it('never times a rate per unit of mass', () => {
    const result = annotateDurations('20 min par kg', fr);
    expect(result).toStrictEqual({ text: '20 min par kg', rewrites: [], untimed: ['20 min'] });
  });

  it('never times a duration pointing back to one already timed', () => {
    const result = annotateDurations('ces 10 minutes', fr);
    expect(result).toStrictEqual({ text: 'ces 10 minutes', rewrites: [], untimed: ['10 minutes'] });
  });

  it('never times a duration in a tip', () => {
    const result = annotateDurations('astuce : 5 minutes suffisent', fr);
    expect(result.text).toBe('astuce : 5 minutes suffisent');
    expect(result.untimed).toStrictEqual(['5 minutes']);
  });

  it('keeps the timer active during a continuous action', () => {
    expect(annotateDurations('pendant 5 minutes sans cesser de remuer', fr).text).toBe(
      'pendant ~{5 minutes} sans cesser de remuer',
    );
  });

  it('makes the timer passive once the oven is switched off', () => {
    expect(annotateDurations('éteindre le four et laisser 10 min', fr).text).toBe(
      'éteindre le four et laisser ~_{10 min}',
    );
  });

  it('reads a no-break space between number and unit like a space', () => {
    expect(annotateDurations('cuire 30 minutes', fr)).toStrictEqual(
      annotateDurations('cuire 30 minutes', fr),
    );
    expect(annotateDurations('cuire 10 à 15 minutes', fr)).toStrictEqual(
      annotateDurations('cuire 10 à 15 minutes', fr),
    );
  });
});
