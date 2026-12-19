import { CONVERT_CONTRACT, type ImportAdapter } from '@wordpress-to-gram/core';
import { LANGUAGE_OPTION, languageOption } from '@wordpress-to-gram/import-core';
import { importHtml } from './import.js';

/**
 * `gram-convert import html <file>`: the command-line face of `importHtml`. The file is an HTML
 * fragment holding one recipe (a post body, an article); the Line[] engine drafts it and checks
 * the draft against the same lines.
 */
export const gramConvertAdapter: ImportAdapter = {
  contract: CONVERT_CONTRACT,
  direction: 'import',
  format: 'html',
  options: {
    language: LANGUAGE_OPTION,
    'source-url': { type: 'string', description: '<url>  where the recipe was read from, written as `source:`' },
  },
  import(input, values) {
    const language = languageOption(values['language']);
    const sourceUrl = values['source-url'];
    return importHtml(input, { language, ...(typeof sourceUrl === 'string' ? { metadata: { sourceUrl } } : {}) });
  },
};
