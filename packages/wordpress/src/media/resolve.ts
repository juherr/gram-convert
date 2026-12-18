/**
 * Maps the image URLs of a document to the files the media plan placed in the corpus, and
 * lists the local image references of a written document.
 */
import { posix } from 'node:path';

import type { ImageResolver } from '@wordpress-to-gram/import-text';
import { originalUploadUrl, uploadsPrefix, type MediaPlan, type MediaPlanOptions } from './plan.js';

/**
 * Resolver for one document: an image URL, resized or not, whose original upload is planned
 * and whose planned path is in `available` becomes that path relative to `fromDir` (both
 * relative to the corpus root). Anything else is `null`, so the document keeps the remote URL.
 * The paths come from `plan`, so names and collision suffixes are those of `planMedia`.
 */
export function imageResolverFor(
  plan: MediaPlan,
  available: ReadonlySet<string>,
  options: Pick<MediaPlanOptions, 'siteHosts' | 'baseUrl'>,
  fromDir: string,
): ImageResolver {
  const byUrl = new Map<string, string>();
  for (const download of plan.downloads) {
    if (available.has(download.path) && !byUrl.has(download.url)) byUrl.set(download.url, download.path);
  }
  return (url) => {
    const original = originalUploadUrl(url, options);
    const path = original === null ? undefined : byUrl.get(original);
    return path === undefined ? null : posix.relative(posix.join('/', fromDir), posix.join('/', path));
  };
}

/**
 * Decoded path of an upload URL below `wp-content/uploads/`, e.g. `2021/03/name.jpg`. Takes a
 * URL accepted by `originalUploadUrl`, whose segments are already checked, and throws on a URL
 * outside the uploads of `baseUrl`.
 */
export function uploadRelativePath(url: string, baseUrl: string): string {
  const pathname = new URL(url).pathname;
  const prefix = uploadsPrefix(baseUrl);
  if (!pathname.startsWith(prefix)) throw new Error(`Not under the site uploads: ${url}`);
  return pathname
    .slice(prefix.length)
    .split('/')
    .map((segment) => decodeURIComponent(segment))
    .join('/');
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---(?:\n|$)/;
const FRONTMATTER_IMAGE = /^image: '(images\/(?:[^'\n]|'')+)'$/gm;
const MARKDOWN_TARGET = /\]\((images\/[^)\s]+)\)/g;

/**
 * Local image references (`images/…`) of a written `.gram` or `.md`: the frontmatter `image`
 * and the Markdown link and image targets, de-duplicated, in document order.
 */
export function localImageRefs(document: string): string[] {
  const found: { at: number; ref: string }[] = [];
  const frontmatter = FRONTMATTER.exec(document);
  if (frontmatter?.[1] !== undefined) {
    const offset = frontmatter.index + 4;
    for (const m of frontmatter[1].matchAll(FRONTMATTER_IMAGE)) {
      found.push({ at: offset + m.index, ref: (m[1] ?? '').replace(/''/g, "'") });
    }
  }
  const bodyStart = frontmatter ? frontmatter.index + frontmatter[0].length : 0;
  for (const m of document.slice(bodyStart).matchAll(MARKDOWN_TARGET)) {
    found.push({ at: bodyStart + m.index, ref: m[1] ?? '' });
  }
  found.sort((a, b) => a.at - b.at);
  return [...new Set(found.map((f) => f.ref))];
}
