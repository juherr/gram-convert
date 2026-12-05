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

- A `LanguagePack` port (French first): ingredient lines, quantities, section titles, yields,
  stopwords and stemming, duration vocabulary.
- A `SiteConventions` port: hosts, base URL, output layout, URL mapping rules.
- Then, behind those two ports: the faithfulness check, annotation and Gram generation.

### M3 — Pilot recipes and output corpus

- The four pilot recipes converted faithfully.
- The output corpus: manifest, URL mapping, JSON and Markdown migration reports.
- The output writer resolves image URLs to the files the media plan downloaded (relative
  `images/<name>` paths, replaying the plan for the same names and collision suffixes) and lists
  the local image references of a written document. The earlier tool's `localImageResolver` and
  `localImageRefs` were left out of the M1 port for that reason.
- Dry-run mode and resumable migrations that keep manual corrections.

### Later

- Recipe-plugin structured data and Schema.org JSON-LD as extraction sources.
- AI-assisted extraction, bound by the "never invent" rule.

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

- Is a recipe plugin present in the source WordPress?
- What is the total volume (posts, pages, media, comments)?
- Which convention stores the complementary metadata (Gram frontmatter, sidecar files, manifest)?
- Which mechanism for AI-assisted extraction?
- How is the CLI distributed (build step, published package, run from source through `tsx`)?
- Which resume strategy after a manual correction?
- Which source of truth in the future: the Git corpus or Mealie?

## Backlog

- Comment filtering for publishable output: comment bodies stay in the raw document and are left
  out of the publishable view (`toPublishable`) until a filtering policy exists.
- The pilot "quiche with peas and fresh goat cheese" has no fixture yet.
- Parse `post_password` and mark protected posts in the publishable view: password-protected posts
  cannot be detected today, so their content reaches the publishable view unmarked.
