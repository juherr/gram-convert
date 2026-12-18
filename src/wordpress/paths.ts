/**
 * Slugs come from untrusted source data and become directory names: accept
 * only the lowercase ASCII shape WordPress generates, never separators or dots.
 */
export function safeSlug(slug: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error(`Unsafe or unexpected slug: ${JSON.stringify(slug)}`);
  }
  return slug;
}
