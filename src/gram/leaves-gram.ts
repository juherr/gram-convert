import type { Line } from '../html/lines.js';

/**
 * Text the Gram grammar would read as markup or comments, or that holds links. A "^" opens a
 * temperature only before "{" (caught by `\{`): Gram reads "^^" and "^_^" as plain text, so
 * those emoticons stay in the recipe.
 */
const UNSAFE_IN_GRAM = /\/\/|https?:|(^|\s)[@#~&]\S|^\[|\{|\}/;

/**
 * Whether a source line cannot live in Gram text: it holds links or Gram-reserved characters.
 * The generator moves such a line to the article, and the segmentation reads it as editorial
 * after the last step.
 */
export const leavesGram = (line: Line): boolean => line.links.length > 0 || UNSAFE_IN_GRAM.test(line.text);
