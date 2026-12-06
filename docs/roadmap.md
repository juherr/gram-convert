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

- The four pilot recipes converted faithfully (#1).
- The output corpus: manifest, URL mapping, JSON and Markdown migration reports (#3).
- The output writer resolves image URLs to the files the media plan downloaded (relative
  `images/<name>` paths, replaying the plan for the same names and collision suffixes) and lists
  the local image references of a written document. The earlier tool's `localImageResolver` and
  `localImageRefs` were left out of the M1 port for that reason (#4).
- Dry-run mode and resumable migrations that keep manual corrections (#9).
- `SiteConventions` gains user-agent, excluded slugs and output layout with the CLI (#6, #7).
- Build `PostMeta` from a `PublishableItem` (#8).
- Emit astro-gram's frontmatter conventions (#5).

### Later

- Recipe-plugin structured data and Schema.org JSON-LD as extraction sources (#15).
- AI-assisted extraction, bound by the "never invent" rule (#16).
- A second language pack (#18).

## MVP acceptance criteria

- [ ] A real WXR export can be processed.
- [ ] All content is inventoried and classified.
- [ ] The four pilot recipes are converted faithfully.
- [ ] The Gram files pass the official validation.
- [ ] Editorial content and media are kept.
- [ ] WordPress ids and historical URLs are preserved.
- [ ] Missing information is not invented.
- [ ] Losses and ambiguities are reported explicitly.
- [ ] Private data is not exposed.
- [ ] The corpus is directly usable by third-party tools.
- [ ] The conversion is documented and reproducible.
- [ ] The converter works independently of the origin blog.

## Open points

- Is a recipe plugin present in the source WordPress? (#14)
- What is the total volume (posts, pages, media, comments)? (#14)
- Which convention stores the complementary metadata (Gram frontmatter, sidecar files, manifest)? (#11)
- Which mechanism for AI-assisted extraction? (#17)
- How is the CLI distributed (build step, published package, run from source through `tsx`)? (#12)
- Which resume strategy after a manual correction? (#13)
- Which source of truth in the future: the Git corpus or Mealie? (#22)

## Backlog

- Comment filtering for publishable output: comment bodies stay in the raw document and are left
  out of the publishable view (`toPublishable`) until a filtering policy exists (#21).
- The pilot "quiche with peas and fresh goat cheese" has no fixture yet (#2).
- Parse `post_password` and mark protected posts in the publishable view: password-protected posts
  cannot be detected today, so their content reaches the publishable view unmarked (#10).
- Non-Celsius temperatures: the generator assumes Celsius for a bare degree sign (#19).
- Typed access to Gram's compiled model instead of casts (`src/check/compiled.ts`), to revisit on
  a Gram upgrade (#20).
- The `c. à soupe` abbreviation is not read as a unit by the French ingredient-line parser (#23).
- `htmlToLines` does not mark `<ul><li>` items as list items (#24).
