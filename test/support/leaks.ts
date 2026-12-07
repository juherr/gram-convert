/**
 * Detectors for private data left in a serialised publishable view. They
 * return counts only: a test must never print what it found, since the
 * input may come from a real export.
 */

import { parseFragment } from 'parse5';

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.([a-z]{2,})\b/gi;
/** Retina and size suffixes (`photo@2x.jpg`) look like e-mails. */
const MEDIA_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg', 'bmp', 'tif', 'tiff', 'heic']);

const IPV4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\d.])/g;
/** Either all eight groups, or a `::` compression: `11:00:00` in a date does not match. */
const IPV6 =
  /(?<![\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{0,4}::(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{0,4})(?![\w:])/gi;

/**
 * Every HTML5 character reference of a text decoded, as a browser would, markup left as text:
 * the text is read as the content of a `textarea`, which decodes references and parses no tag.
 */
export function decodeHtml(text: string): string {
  const textarea = parseFragment(`<textarea>${text.replace(/<\/textarea/gi, '')}</textarea>`).childNodes[0];
  const content = textarea && 'childNodes' in textarea ? textarea.childNodes[0] : undefined;
  return content && 'value' in content ? content.value : '';
}

export function countEmailLike(text: string): number {
  let count = 0;
  for (const match of text.matchAll(EMAIL)) {
    if (!MEDIA_EXTENSIONS.has((match[1] ?? '').toLowerCase())) count += 1;
  }
  return count;
}

export function countIpv4(text: string): number {
  return [...text.matchAll(IPV4)].length;
}

export function countIpv6(text: string): number {
  // A bare `::` (CSS pseudo-elements, C++-like text) is not an address.
  return [...text.matchAll(IPV6)].filter((m) => m[0] !== '::').length;
}

/** How many of the given values appear verbatim in the text (empty values ignored). */
export function countPresent(text: string, values: Iterable<string>): number {
  let count = 0;
  for (const value of new Set(values)) {
    if (value !== '' && text.includes(value)) count += 1;
  }
  return count;
}
