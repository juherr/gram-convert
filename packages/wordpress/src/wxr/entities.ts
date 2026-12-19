import { decodeHTML, DecodingMode } from 'entities';

/**
 * Decodes, once, every HTML5 character reference WordPress leaves in plain-text fields (titles,
 * term names): named (`&commat;`, `&eacute;`), decimal and hexadecimal. Nothing else is touched:
 * text that looks like markup (`Tarte <maison>`) stays text, and a double-encoded reference
 * (`&amp;#64;`) becomes the literal text `&#64;`.
 *
 * `DecodingMode.Legacy` is, per `entities/dist/decode.d.ts` (9.0.0), the mode of "entities in
 * text nodes that can end with any character", and the one parse5's tokenizer starts outside
 * attributes: titles and term names decode as post bodies do. So legacy references without a
 * semicolon decode (`&copy 2024`, `Tips &notes` gives `Tips ¬es`) unless the name runs on
 * into an alphanumeric that makes it unknown (`AT&Tcopy`, `Fish &chips` stay); `&#0;` and code
 * points past U+10FFFF become U+FFFD, and C1 references (`&#x80;`) take their windows-1252 value.
 */
export function decodeHtmlEntities(value: string): string {
  return decodeHTML(value, DecodingMode.Legacy);
}
