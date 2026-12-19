/** The registry of language packs, keyed by their code. */
import { en } from './en/index.js';
import { fr } from './fr/index.js';
import type { LanguagePack } from './types.js';

const PACKS: ReadonlyMap<string, LanguagePack> = new Map([
  [en.code, en],
  [fr.code, fr],
]);

/** The language pack of this code; an unknown code is an error naming the known ones. */
export function languagePack(code: string): LanguagePack {
  const pack = PACKS.get(code);
  if (pack === undefined) {
    throw new Error(`Unknown language "${code}"; known: ${[...PACKS.keys()].join(', ')}`);
  }
  return pack;
}
