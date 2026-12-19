import { CONVERT_CONTRACT, type ImportAdapter } from '@wordpress-to-gram/core';
import { LANGUAGE_OPTION, languageOption } from '@wordpress-to-gram/import-core';
import { importJsonLd } from './import.js';

/** `gram-convert import jsonld <file>`: the command-line face of `importJsonLd`. */
export const gramConvertAdapter: ImportAdapter = {
  contract: CONVERT_CONTRACT,
  direction: 'import',
  format: 'jsonld',
  options: {
    language: LANGUAGE_OPTION,
    'source-url': { type: 'string', description: '<url>  where the recipe was read from, written as `source:`' },
  },
  import(input, values) {
    const language = languageOption(values['language']);
    const sourceUrl = values['source-url'];
    return importJsonLd(input, { language, ...(typeof sourceUrl === 'string' ? { metadata: { sourceUrl } } : {}) });
  },
};
