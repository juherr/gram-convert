import { describe, expect, it } from 'vitest';
import { isIsoDate } from '@wordpress-to-gram/export-schema-org';

describe('isIsoDate', () => {
  it.each([
    '2026-12-06',
    '2024-02-29',
    '2026-12-06T08:30Z',
    '2026-12-06T08:30:15.250Z',
    '2026-12-06T08:30:00+01:00',
    '2026-12-06T23:59:59-05:30',
    '2026-12-06T08:30:00+14:00',
    '2026-12-06T08:30:00-12:00',
    '2026-12-06T08:30:00+05:45',
    '2026-12-06T08:30:00+00:00',
  ])('accepts %s', (value) => {
    expect(isIsoDate(value)).toBe(true);
  });

  it.each([
    ['a date-time without a zone', '2026-12-06T08:30'],
    ['a date-time with seconds and no zone', '2026-12-06T08:30:15.250'],
    ['an offset beyond +14:00', '2026-12-06T08:30+14:30'],
    ['an offset of +23:00', '2026-12-06T08:30+23:00'],
    ['an offset before -12:00', '2026-12-06T08:30-12:30'],
    ['offset minutes of 60', '2026-12-06T08:30+01:60'],
    ['an offset beyond 23 hours', '2026-12-06T08:30+24:00'],
    ['an offset without a colon', '2026-12-06T08:30+0100'],
    ['hour 24', '2026-12-06T24:00Z'],
    ['minute 60', '2026-12-06T08:60Z'],
    ['second 60', '2026-12-06T08:30:60Z'],
    ['a date that does not exist', '2026-02-30'],
    ['a time without a date', 'T08:30Z'],
  ])('refuses %s', (_, value) => {
    expect(isIsoDate(value)).toBe(false);
  });
});
