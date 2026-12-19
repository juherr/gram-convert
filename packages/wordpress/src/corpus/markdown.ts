/**
 * The Markdown document of an article or a page: the shared frontmatter (no yield), then each
 * source line as Markdown, images through the image resolver, links through the link resolver.
 */
import type { ImageResolver, LinkResolver } from '@wordpress-to-gram/import-text';
import { markdownLine } from '@wordpress-to-gram/import-text';
import type { PostMeta } from '../post-meta.js';
import { wordpressFrontmatter } from '../post-meta.js';
import { htmlToLines } from '@wordpress-to-gram/import-html';
import type { SiteConventions } from '../site/conventions.js';
import type { PublishableItem } from '../wxr/privacy.js';

/** Frontmatter, a blank line and the lines joined by blank lines; the frontmatter alone when empty. */
export function markdownDocument(
  item: PublishableItem,
  meta: PostMeta,
  conventions: SiteConventions,
  resolveImage: ImageResolver,
  resolveLink: LinkResolver = () => null,
): string {
  const frontmatter = wordpressFrontmatter(meta, conventions, resolveImage);
  const body = htmlToLines(item.contentHtml)
    .map((line) => markdownLine(line, resolveImage, resolveLink))
    .filter(Boolean)
    .join('\n\n');
  return body ? `${frontmatter}\n${body}\n` : frontmatter;
}
