/** The French language pack. */
import type { LanguagePack } from '../types.js';
import {
  contentWords,
  isInstructionLead,
  mentionsIngredients,
  parseNumber,
  pluralVariant,
  sameUnitWord,
  sectionTitle,
  splitList,
  stem,
  turnedAround,
  yieldOf,
} from './grammar.js';
import { parseIngredientLine, quantityBefore, statesQuantity } from './ingredient-line.js';
import { vocabulary } from './vocabulary.js';

export const fr: LanguagePack = {
  code: 'fr',
  parseIngredientLine,
  quantityBefore,
  statesQuantity,
  sectionTitle,
  yieldOf,
  isInstructionLead,
  mentionsIngredients,
  contentWords,
  stem,
  sameUnitWord,
  splitList,
  turnedAround,
  pluralVariant,
  parseNumber,
  vocabulary,
};
