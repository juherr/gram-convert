/**
 * The one place where typographic variants are folded into their plain form, so that text
 * written with no-break spaces (U+00A0, U+202F) or the typographic apostrophe (U+2019) reads
 * like text written with ASCII spaces and apostrophes. Comparisons apply it on both sides.
 */
export function normalizeTypography(text: string): string {
  return text.replace(/[  ]/g, ' ').replace(/’/g, "'");
}
