# Schema.org parity with astro-gram

The audit of #110: `exportSchemaOrgRecipe` (`@gram-convert/export-schema-org`) against
astro-gram's `recipeToJsonLd`, before astro-gram consumes the package (astro-gram#220).
Measured on 2026-12-20 at astro-gram a15b8b6, Gram 1.7.1 on both sides.

## Method

`test/fixtures/schema-org/generate-reference.ts`, run from an astro-gram checkout, writes
astro-gram's output for every fixture entry (51 recipes) into `astro-gram-a15b8b6.json`:

| Mode | astro-gram call | Exporter call |
|---|---|---|
| `default` | `recipeToJsonLd(recipe)` | `{}` |
| `locale_fr` | `astroGram.lang = 'fr'` | `{ locale: 'fr' }` |
| `computed` | `{ durations: 'computed' }` | `{ computedDurations: true }` |
| `steps` | `{ url, stepIdPrefix: 'r' }` | `{ url, stepUrl: (n) => url#r-step-n }` |
| `site` | url with query and fragment, description, two authors, two images, a `Date` and an offset date-time | the same options |
| `site_empty` | `''` description and dates, `[]` authors | the same options |

plus `durationIssues` (the keys it lists) and `richResultGaps`. `test/unit/export/parity.test.ts`
compares every mode as a whole JSON value, and the durations astro-gram leaves out with the
exporter's losses. astro-gram's JSON-LD code (`src/json-ld.ts`, `src/meta.ts`, `src/date.ts`) is
unchanged between 567f1d7, where the exporter was ported from, and a15b8b6; the 35 entries
measured at 567f1d7 give the same output at a15b8b6.

## Coverage

| Topic | Fixtures, modes |
|---|---|
| Metadata precedence (options over frontmatter, empty options) | every entry in `site`, `site_empty` |
| Dates | `dates/` (named, look-alike, misnamed, mixed, variants, WordPress keys), `site` (`Date`, offset), `differences/zoneless-date.gram` |
| Durations | `durations/` (authored with seconds and days, unpaired, unreadable), `computed` |
| Sections | `recipes/`, `components/`, `declarations/` |
| Alternatives | `alternatives/`, `quantities/alternatives.gram`, `quantities/variantes.gram` |
| Quantities | `quantities/` (fractions, ranges, units, French measures, `@use` parts), `optional/` |
| Localization | `locale_fr`, `json-ld-locale/`, `language-list/` |
| Step URLs | `steps`, `site` (query kept, fragment replaced) |
| Names and escaping | `prototype-names/`, `mention-aliases/`, `xss/` |
| Diagnostics | `durationIssues` against losses; `richResultGaps` recorded |

## Differences

Equal everywhere but these, each listed in `REVIEWED_DIFFERENCES` with a fixture:

1. **Cookware sharing an id with an ingredient** (`differences/cookware-id.gram`): the exporter
   names it from the cookware registry (`Pan`), as astro-gram's own `GramSteps` does; astro-gram's
   JSON-LD reads the ingredient registry first (`pan`).
2. **Date-time without a zone** (`differences/zoneless-date.gram`): astro-gram publishes
   `2026-12-06T08:30:00`; the exporter leaves it out and reports a loss, since it names no
   instant (PR #91). Once astro-gram uses the exporter, such a frontmatter date leaves its pages.

What the exporter's API does differently, outside the JSON-LD value:

- **Errors**: an invalid date or step URL throws `SchemaOrgOptionError`, where astro-gram throws
  an `Error` with the code `ASTRO_GRAM_INVALID_DATE` or `ASTRO_GRAM_INVALID_STEP_URL`; astro-gram
  maps one to the other.
- **Losses**: the exporter returns every value the JSON-LD does not carry (unmapped frontmatter,
  comments, declarations, section titles, retro planning, reference amounts), a superset of
  `durationIssues`.
- **Step URLs** come from a `stepUrl` function, not from `GramSteps`' `idPrefix`: the anchor
  scheme is the site's.
- **Language**: the formatting language when the recipe has none is the `locale` option, not the
  loader's `astroGram.lang`.

## Stays in astro-gram

- `serializeJsonLd`, the HTML-safe serialization into a `<script>` element.
- `richResultGaps` (Google's required `name` and `image`), computed from the output.
- The `stepIdPrefix` to `stepUrl` bridge with `GramSteps`, and the language of the loader.
- The `image` frontmatter: astro-gram resolves it through Astro's image pipeline and passes the
  URL; the exporter reports it as a loss (`needsOption`) until it is given the `image` option.
