import { AdapterUsageError, CONVERT_CONTRACT, type AdapterValues, type ImportAdapter } from '@wordpress-to-gram/core';
import { languagePack, type LanguagePack } from '@wordpress-to-gram/import-core';
import { importJsonLd } from './import.js';

/** `gram-convert import jsonld <file>`: the command-line face of `importJsonLd`. */
export const gramConvertAdapter: ImportAdapter = {
  contract: CONVERT_CONTRACT,
  direction: 'import',
  format: 'jsonld',
  options: {
    language: { type: 'string', description: '<code>  language pack of the recipe text (required; known: en, fr)' },
    'source-url': { type: 'string', description: '<url>  where the recipe was read from, written as `source:`' },
  },
  import(input, values) {
    const language = packOf(values['language']);
    const sourceUrl = values['source-url'];
    return importJsonLd(input, { language, ...(typeof sourceUrl === 'string' ? { metadata: { sourceUrl } } : {}) });
  },
};

function packOf(value: AdapterValues[string]): LanguagePack {
  if (typeof value !== 'string') throw new AdapterUsageError('--language <code> is required: the recipe text is read by its language pack');
  try {
    return languagePack(value);
  } catch (error) {
    throw new AdapterUsageError(error instanceof Error ? error.message : String(error));
  }
}
