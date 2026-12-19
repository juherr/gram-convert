import { unsafeInGram } from '@wordpress-to-gram/import-core';
import type { Line } from './line.js';

/**
 * Whether a source line cannot live in Gram text: it holds links or Gram-reserved characters
 * (`unsafeInGram`). The generator moves such a line to the article, and the segmentation reads it
 * as editorial after the last step.
 */
export const leavesGram = (line: Line): boolean => line.links.length > 0 || unsafeInGram(line.text);
