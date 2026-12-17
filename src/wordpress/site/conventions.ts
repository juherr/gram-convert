import type { LanguagePack } from '../../import/core/language/types.js';

/**
 * Where each part of the corpus goes, relative to the output directory. `images` is the name
 * of the images sub-directory inside each kind directory (`recipes/images/…`).
 */
export interface OutputLayout {
  recipes: string;
  articles: string;
  pages: string;
  images: string;
  reports: string;
}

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
  /** The user-agent sent when downloading media. */
  userAgent: string;
  /** WordPress slugs left out of the corpus (counted in the report). */
  excludedSlugs: readonly string[];
  /** Where each part of the corpus goes. */
  outputLayout: OutputLayout;
}

/** What `siteConventions` accepts on top of the language; a partial layout is merged. */
export type SiteConventionsOverrides = Partial<Omit<SiteConventions, 'language' | 'outputLayout'>> & {
  outputLayout?: Partial<OutputLayout>;
};

/** The category WordPress assigns to a post given none. */
export const DEFAULT_IGNORED_CATEGORIES: readonly string[] = ['uncategorized'];

export const DEFAULT_USER_AGENT = 'wordpress-to-gram';

export const DEFAULT_OUTPUT_LAYOUT: Readonly<OutputLayout> = Object.freeze({
  recipes: 'recipes',
  articles: 'articles',
  pages: 'pages',
  images: 'images',
  reports: 'reports',
});

/** The `/%postname%/` permalink structure: the slug at the root of the site. */
export function postnamePermalink(baseSiteUrl: string, slug: string): string {
  return `${baseSiteUrl.replace(/\/$/, '')}/${slug}/`;
}

export function siteConventions(language: LanguagePack, overrides: SiteConventionsOverrides = {}): SiteConventions {
  return {
    language,
    ignoredCategories: overrides.ignoredCategories ?? DEFAULT_IGNORED_CATEGORIES,
    expectedPermalink: overrides.expectedPermalink ?? postnamePermalink,
    userAgent: overrides.userAgent ?? DEFAULT_USER_AGENT,
    excludedSlugs: overrides.excludedSlugs ?? [],
    outputLayout: { ...DEFAULT_OUTPUT_LAYOUT, ...definedOnly(overrides.outputLayout ?? {}) },
  };
}

function definedOnly(layout: Partial<OutputLayout>): Partial<OutputLayout> {
  return Object.fromEntries(Object.entries(layout).filter(([, v]) => v !== undefined)) as Partial<OutputLayout>;
}
