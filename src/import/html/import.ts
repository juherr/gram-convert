/** The library entry point of HTML sources: the HTML is read into lines, then imported. */
import type { ImportOptions, ImportResult } from '../core/result.js';
import { importText } from '../text/import.js';
import { htmlToLines } from './lines.js';

/** Imports a recipe from an HTML fragment (a post body, an article). */
export function importHtml(html: string, options: ImportOptions): ImportResult {
  return importText(htmlToLines(html), options, 'html');
}
