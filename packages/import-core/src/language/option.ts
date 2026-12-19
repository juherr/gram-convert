/** The `--language <code>` option every `gram-convert import` adapter takes. */
import { AdapterUsageError, type AdapterValues } from '@wordpress-to-gram/core';
import { languagePack } from './index.js';
import type { LanguagePack } from './types.js';

/** The `language` option of an import adapter: required, read by `languagePack`. */
export const LANGUAGE_OPTION = {
  type: 'string',
  description: '<code>  language pack of the recipe text (required; known: en, fr)',
} as const;

/** The language pack a `--language` value names; an `AdapterUsageError` (exit code 2) otherwise. */
export function languageOption(value: AdapterValues[string]): LanguagePack {
  if (typeof value !== 'string') throw new AdapterUsageError('--language <code> is required: the recipe text is read by its language pack');
  try {
    return languagePack(value);
  } catch (error) {
    throw new AdapterUsageError(error instanceof Error ? error.message : String(error));
  }
}
