/** The library entry point of HTML sources: the HTML is read into lines, then imported. */
import type { ImportOptions, ImportResult } from '@wordpress-to-gram/import-core';
import { importText } from '@wordpress-to-gram/import-text';
import { htmlToLines } from './lines.js';

/** Imports a recipe from an HTML fragment (a post body, an article). */
export function importHtml(html: string, options: ImportOptions): ImportResult {
  return importText(htmlToLines(html), options, 'html');
}
