/**
 * The Markdown document of an article or a page: the shared frontmatter (no yield), then each
 * source line as Markdown, images through the resolver.
 */
import { documentFrontmatter } from '../gram/frontmatter.js';
import type { ImageResolver, PostMeta } from '../gram/generate.js';
import { markdownLine } from '../gram/generate.js';
import { htmlToLines } from '../html/lines.js';
import type { SiteConventions } from '../site/conventions.js';
import type { PublishableItem } from '../wxr/privacy.js';

/** Frontmatter, a blank line and the lines joined by blank lines; the frontmatter alone when empty. */
export function markdownDocument(
  item: PublishableItem,
  meta: PostMeta,
  conventions: SiteConventions,
  resolveImage: ImageResolver,
): string {
  const frontmatter = documentFrontmatter(meta, conventions, resolveImage);
  const body = htmlToLines(item.contentHtml)
    .map((line) => markdownLine(line, resolveImage))
    .filter(Boolean)
    .join('\n\n');
  return body ? `${frontmatter}\n${body}\n` : frontmatter;
}
