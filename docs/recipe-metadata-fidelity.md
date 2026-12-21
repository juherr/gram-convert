# Recipe metadata across a JSON-LD migration

The audit of #100: what becomes of the Schema.org `Recipe` metadata Google reads
([Recipe structured data](https://developers.google.com/search/docs/appearance/structured-data/recipe))
when a recipe is imported with `@gram-convert/import-jsonld` and published again by
`@gram-convert/export-schema-org`, the exporter astro-gram uses (ADR-0019 there). Measured on
2026-12-21 with Gram 1.7.1.

## Method

`test/fixtures/jsonld/google-recipe.json` is a hand-written `Recipe` (CC0) that states every
property of Google's list: nested authors (a `Person` with `url` and `sameAs`, an
`Organization`), two images, description, cuisine, category, keywords, yields, the three
durations, `aggregateRating`, `nutrition`, a `VideoObject`, and steps with `name`, `url`, `image`
and a `Clip`. `test/unit/jsonld/metadata-roundtrip.test.ts` imports it, exports the Gram draft
with the page URL the site would give, and checks that:

- every source value the matrix marks *carried* is published again, equal;
- every other value is a loss at its exact JSON Pointer, with its reason, and no other loss is
  reported;
- no source property is left out of both lists;
- the export states nothing the source does not (beyond `url`, the site's, and `isBasedOn`, the
  source URL).

## Matrix

| Property | Gram (frontmatter or body) | Export | Owner of the gap |
|---|---|---|---|
| `name` | `title` | `name` | carried |
| `description` | `description` | `description` | carried |
| `author` names | `author` (a list of names) | `Person`s | carried |
| `author` type other than `Person` | not representable | published as `Person` | loss `type` at `/author/n/@type`; Gram (`author` holds names only) |
| `author` `url`, `sameAs` | not representable | absent | loss `unmapped`; Gram |
| `datePublished`, `dateModified` | `date`/`published`, `lastUpdated`/`updated` | same instant, in UTC | carried |
| `inLanguage` | `language`, the source tag when it names the pack's language (`fr-FR`) and is structurally valid (`isLanguageTag`: Unicode BCP 47, as `Intl.getCanonicalLocales` checks it, no registry lookup); otherwise the pack's code, with no loss yet (#130) | `inLanguage` | carried (the region was dropped before #100) |
| `recipeCategory` | `category` (one) | `recipeCategory` | carried; a second value is a loss `list` |
| `recipeCuisine` | `cuisine` (one, an astro-gram convention, not a Gram key) | `recipeCuisine` | carried; a second value is a loss `list` |
| `keywords` | `tags` | `keywords` | carried |
| `recipeYield` | `portions`, `makes` | `recipeYield` | carried |
| `prepTime`, `cookTime`, `totalTime` | `prep_time`, `cook_time`, `total_time` (conventions, not Gram keys) | ISO 8601 | carried |
| `image` (first) | `image` (convention) | the site's (`image` option; astro-gram resolves the file) | site |
| `image` width, height, more images | not representable | absent | loss `unmapped` / `list`; Gram and the site |
| `url` | `source` | `isBasedOn`; `url` is the page the site gives | carried as provenance |
| `aggregateRating` | not representable | absent | loss `unmapped`; the site (ratings come from its readers, not from the recipe) |
| `nutrition` | not representable | absent | loss `unmapped`; Gram |
| `video` | not representable | absent | loss `unmapped`; Gram, or a site convention like `image` |
| `recipeIngredient` | ingredient mentions | Gram's shopping list ("150 g sucre", in order of first use) | rebuilt, compared by the fidelity check |
| `recipeInstructions` text | steps, sections | `HowToStep`s, timers as Gram formats them ("35 min") | rebuilt |
| step `name` saying more than the start of its text | not representable | absent | loss `stepName`; Gram |
| step `url` | not representable | `stepUrl` option (astro-gram's step anchors) | loss `unmapped`: a source URL is provenance, never the published step URL |
| step `image`, `video` | not representable | absent | loss `unmapped`; Gram |

## Upstream candidates

None is filed yet. What Gram 1.7.1 cannot hold, from its `FRONTMATTER_KEYS` and its step model,
and that a Gram file could own: author links and kinds (an `author` richer than names), a
`video`, `nutrition`, step names and step media. `cuisine` and the `*_time` keys are
conventions astro-gram and gram-convert share, not Gram keys. Ratings and page URLs belong to
the site. Gram's own Schema.org export is gram#7; these candidates go with it, and only once a
real corpus shows the values (the two inspected WordPress exports hold no structured recipe
data, #15).
