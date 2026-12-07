# Roadmap

## Milestones

### M0 — Skeleton

Tooling (mise, TypeScript, Vitest, CI with an engines-floor job), documentation and a smoke test
proving that the official Gram packages resolve and compile.

### M1 — Port of the generic modules

Status: done.

Port the blog-independent modules of an earlier, blog-specific migration tool, with synthetic
tests only:

- `wxr/`: WXR parsing, entities, media references;
- `html/lines`: HTML to `Line[]`;
- `gram/`: the toolchain wrapper (parse, compile, format) and step text helpers;
- `review/`: review data for a converted recipe;
- `media/`: the media plan, with the host and the output layout as parameters;
- a privacy filter on outputs (post metadata allow-list, stable pseudonyms for commenters).

### M2 — Language pack, site conventions, faithfulness

Status: done.

- A `LanguagePack` port with a French pack: ingredient lines, quantities, section titles, yields,
  stopwords and stemming, duration vocabulary; typography normalised in one place.
- A `SiteConventions` port: the language, ignored categories and the expected permalink; images
  resolved through a resolver passed as a parameter.
- Behind those two ports: post segmentation and inventory, annotation, the deterministic Gram
  draft, and the faithfulness check with its 21 error codes.

### M3 — Pilot recipes and output corpus

Status: done. Design:
`docs/superpowers/specs/2026-12-06-m3-pilot-recipes-output-corpus-design.md`.

- The four pilot recipes are converted faithfully: on the real export, each is a recipe with a
  clean toolchain and zero faithfulness errors, checked by the opt-in acceptance test (#1).
- The output corpus: manifest, URL mapping, JSON and Markdown migration reports (#3).
- Image URLs resolve to the files actually acquired (`images/<file>` relative to the document,
  same names and collision suffixes as the media plan); the report lists the local references
  whose file is missing (#4).
- Dry-run mode and resumable migrations by content hashes that keep manual corrections (#9, #13).
- The `wp2gram` CLI (`inventory`, `migrate`), run from source (#6, #12); `SiteConventions` gains
  user-agent, excluded slugs and output layout, read from a JSON config file (#7).
- `PostMeta` built from a `PublishableItem` (#8); astro-gram's frontmatter conventions (#5);
  complementary metadata split between frontmatter, review file, manifest and reports (#11).
- Password-protected posts detected and left out of the corpus (#10).
- `<ul><li>` items read as list items (#24); `c. à soupe` read as a unit (#23); a hand-written
  fixture for the fourth pilot shape (#2).

### Later

- Recipe-plugin structured data and Schema.org JSON-LD as extraction sources (#15).
- AI-assisted extraction, bound by the "never invent" rule (#16).
- A second language pack (#18).

## MVP acceptance criteria

- [x] A real WXR export can be processed.
- [x] All content is inventoried and classified.
- [x] The four pilot recipes are converted faithfully.
- [x] The Gram files pass the official validation: on the real export, every recipe passes the
  official toolchain.
- [x] Editorial content and media are kept. On the real export, `migrate --download` fetches
  every referenced medium (239, none missing, no missing image) and reruns leave the corpus
  unchanged; copying from a local uploads directory (`--media`) is unit-tested only.
- [x] WordPress ids and historical URLs are preserved (manifest, `url-map.json`, review files).
- [x] Missing information is not invented.
- [x] Losses and ambiguities are reported explicitly.
- [x] Private data is not exposed. The publishable view filters the export's private fields and
  redacts the e-mail addresses published in item text, each reported as a loss.
- [x] The corpus is directly usable by third-party tools. On the real export, astro-gram's
  corpus check builds every recipe page with no integration defect, and each page's JSON-LD
  carries `datePublished` and `dateModified`.
- [x] The conversion is documented and reproducible.
- [x] The converter works independently of the origin blog.

## Open points

- Which mechanism for AI-assisted extraction? (#17)
- Which source of truth in the future: the Git corpus or Mealie? (#22)

Settled by the M3 design: the source has no recipe plugin and its volume is measured (#14); the
complementary metadata is split by use (#11); the CLI runs from source through `tsx` (#12); a
rerun resumes by content hashes (#13).

## Backlog

- Comment filtering for publishable output: comment bodies stay in the raw document and are left
  out of the publishable view (`toPublishable`) until a filtering policy exists (#21).
- Non-Celsius temperatures: the generator assumes Celsius for a bare degree sign (#19).
- Typed access to Gram's compiled model instead of casts (`src/check/compiled.ts`), to revisit on
  a Gram upgrade (#20).
- Faithfulness errors remain on 6 of the 229 recipes of the real export (2 `group-without-steps`,
  3 `ingredient-mismatch`, 1 `quantity-contradicts-text`); the migration report lists them with
  every other point to decide as review items (`reviewItems`). Some are source ambiguities, the
  rest are tracked in #29, #54, #55, #57 and #58.
- Editorial text after the last step of a recipe: closing variants, options, asides and link
  lists now move to the article, and an undecidable closing line is reported
  (`trailing-text-ambiguous`); detecting the remaining editorial lines is #45.
