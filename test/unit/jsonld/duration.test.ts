import { describe, expect, it } from 'vitest';
import { gramDuration } from '@wordpress-to-gram/import-jsonld';

describe('gramDuration', () => {
  it('writes each ISO 8601 component with its Gram unit, as stated', () => {
    expect(gramDuration('PT20M')).toEqual({ ok: true, text: '20 min' });
    expect(gramDuration('PT1H30M')).toEqual({ ok: true, text: '1 h 30 min' });
    expect(gramDuration('PT90M')).toEqual({ ok: true, text: '90 min' });
    expect(gramDuration('P1DT2H')).toEqual({ ok: true, text: '1 d 2 h' });
    expect(gramDuration('PT1H0M')).toEqual({ ok: true, text: '1 h' });
    expect(gramDuration('PT1.5H')).toEqual({ ok: true, text: '1.5 h' });
    expect(gramDuration('PT45S')).toEqual({ ok: true, text: '45 s' });
  });

  it('refuses what Gram cannot say as stated', () => {
    expect(gramDuration('PT0M')).toEqual({ ok: false, reason: 'zero' });
    expect(gramDuration('P1W')).toEqual({ ok: false, reason: 'calendarUnit' });
    expect(gramDuration('P1M')).toEqual({ ok: false, reason: 'calendarUnit' });
    for (const bad of ['20 min', 'PT', 'P', 'PT1H30', '-PT1H', '']) expect(gramDuration(bad)).toEqual({ ok: false, reason: 'notIsoDuration' });
  });
});
