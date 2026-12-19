/**
 * What source text may become in the outputs: text the Gram grammar would misread, and source
 * text written literally in the Markdown article. Shared by every import adapter.
 */

/**
 * Text the Gram grammar would read as markup or comments, or that holds a URL. A "^" opens a
 * temperature only before "{" (caught by `\{`): Gram reads "^^" and "^_^" as plain text, so
 * those emoticons stay in the recipe. Any "|" is refused: Gram 1.7 accepts it only between
 * alternative ingredients or cookware, and fails to parse a step holding one anywhere else.
 * Refusing every "|" is deliberately conservative (a source's "|" is never our alternative
 * markup); revisit it when Gram can represent a literal "|" in step text.
 */
const UNSAFE_IN_GRAM = /\/\/|https?:|(^|\s)[@#~&]\S|^\[|\{|\}|\|/;

/** Whether a source text cannot live in Gram text as written. */
export const unsafeInGram = (text: string): boolean => UNSAFE_IN_GRAM.test(text);

/** Source text is untrusted: decoded entities must not become live HTML in Markdown. */
export const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Source text is literal: Markdown link, image, emphasis and code syntax it holds is
 * backslash-escaped (`<` is already an entity), so only the links an adapter writes are live.
 */
export const markdownLiteral = (s: string): string => escapeHtml(s).replace(/[\\[\]()*_`!]/g, '\\$&');
