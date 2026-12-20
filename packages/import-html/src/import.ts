/** The library entry point of HTML sources: the HTML is read into lines, then imported. */
import type { ImportOptions, ImportResult } from '@gram-convert/import-core';
import { importText } from '@gram-convert/import-text';
import { htmlToLines } from './lines.js';

/** Imports a recipe from an HTML fragment (a post body, an article). */
export function importHtml(html: string, options: ImportOptions): ImportResult {
  return importText(htmlToLines(html), options, 'html');
}
