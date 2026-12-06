import type { LanguagePack } from '../language/types.js';

/**
 * The site port: what a blog decides for itself rather than its language. The core receives
 * it as an explicit argument; `siteConventions` fills in the WordPress defaults.
 */
export interface SiteConventions {
  /** The language the site is written in. */
  language: LanguagePack;
  /** Category slugs left out of the generated categories. */
  ignoredCategories: readonly string[];
  /** The permalink a post of this slug should have under the site's permalink structure. */
  expectedPermalink(baseSiteUrl: string, slug: string): string;
}

/** The category WordPress assigns to a post given none. */
export const DEFAULT_IGNORED_CATEGORIES: readonly string[] = ['uncategorized'];

/** The `/%postname%/` permalink structure: the slug at the root of the site. */
export function postnamePermalink(baseSiteUrl: string, slug: string): string {
  return `${baseSiteUrl.replace(/\/$/, '')}/${slug}/`;
}

export function siteConventions(
  language: LanguagePack,
  overrides: Partial<Omit<SiteConventions, 'language'>> = {},
): SiteConventions {
  return {
    language,
    ignoredCategories: overrides.ignoredCategories ?? DEFAULT_IGNORED_CATEGORIES,
    expectedPermalink: overrides.expectedPermalink ?? postnamePermalink,
  };
}
