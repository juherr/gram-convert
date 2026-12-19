/**
 * A Schema.org date (`datePublished`, `dateModified`) as the metadata holds it: a day, or a zoned
 * date-time read as its day and its UTC instant. The mapping and the fidelity check share it, so
 * the check compares the frontmatter with the value the source states, normalised the same way.
 */
import type { SourceDate } from '@wordpress-to-gram/import-core';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ZONED = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** A Schema.org date as the metadata holds it, or null when it is neither a day nor a zoned date-time. */
export function sourceDate(value: string): SourceDate | null {
  const text = value.trim();
  if (ISO_DAY.test(text)) return { day: text };
  const zoned = ZONED.exec(text);
  const time = zoned ? Date.parse(text) : Number.NaN;
  if (!zoned || Number.isNaN(time)) return null;
  // The day is the source's own; the instant is its UTC reading, to the second.
  return { day: zoned[1] ?? '', instant: new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z') };
}
