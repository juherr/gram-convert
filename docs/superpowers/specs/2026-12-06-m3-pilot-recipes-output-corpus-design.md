# M3 — Pilot recipes and output corpus (design)

Status: approved design, 2026-12-06. Milestone: "M3 — Pilot recipes and output corpus".

## Intent

M2 left a library: WXR parsing, the publishable view, the `LanguagePack` and `SiteConventions`
ports, the deterministic Gram draft and the faithfulness check. Nothing runs end to end yet. M3
turns it into a tool someone can run on a real export: a CLI that writes a portable Git corpus
(recipes, editorial content, media, provenance, URL mapping, manifest, migration reports), keeps
manual corrections across reruns, and converts the four pilot recipes faithfully, which is the
MVP criterion that closes the milestone.

## Goals

- `npm run wp2gram -- migrate …` writes the corpus from a WXR export and a media source.
- `npm run wp2gram -- inventory …` prints the content-free inventory.
- The corpus is directly usable by astro-gram (the Astro loader for `.gram` recipes) and by any
  tool that reads Gram and Markdown.
- A rerun keeps every manual correction; a dry run shows what a run would do without writing.
- The four pilot recipes pass the official Gram toolchain and the faithfulness check on the real
  export, with nothing invented and every loss reported.

## Non-goals

- Publishing the package (licensing is undecided; Gram is GPL-3.0-or-later).
- Recipe-plugin or JSON-LD extraction (#15): the measured export has neither.
- AI-assisted extraction (#16, #17), a second language pack (#18).
- Writing comments to the corpus (#21): only their count reaches the report.
- Re-applying manual corrections on top of a newer generator output (three-way merge).

## Anti-goals

- A corpus that leaks what was never public: drafts, private posts, password-protected posts,
  author logins or e-mails, commenter identities, non-allow-listed post meta, or an e-mail
  address the site published in a body, a title or an excerpt.
- A rerun that silently overwrites a human correction.
- A frontmatter that astro-gram renders as noise (`wp_id: 1234` under every recipe).
- Anything specific to the source blog in the repository: content, names, slugs, URLs, fixtures.

## Constraints (carried from the project)

- Nothing blog-specific in the repository; blog behaviour goes through `SiteConventions` and the
  language pack; fixtures are hand-written. The pilot recipes are named only by an environment
  variable at acceptance time.
- Never invent data: a missing quantity, duration, yield, image alt text or date stays missing
  and is reported. A valid Gram file is not a faithful one; both statuses are reported apart.
- Everything written to the corpus is derived from `toPublishable`, never from the raw
  `WxrDocument`. `buildInventory` keeps reading the raw document, since its output is counts.
  `toPublishable` replaces every e-mail address of an item's text fields by
  `[e-mail redacted]` and drops `mailto:` hrefs; the report records each redaction as a loss on
  the item, with a count and never the address.
- Exact pinned dependency versions; no new runtime dependency unless the plan justifies it
  (`node:util` `parseArgs`, `node:crypto`, `node:fs` and the global `fetch` cover M3).
- TDD: the failing test first.
- An agent that touches the real export, or the code of the earlier blog-specific tool, reports
  only counts and summaries, never extracts.

## Measured source (#14)

Counts only, from the real export (2026-12-06): 231 published posts, 106 drafts, 4 private posts,
4 pages, 253 attachments, 232 posts with a featured image, 255 `<img>` in bodies (247 distinct
site uploads, 6 external on one host), 311 approved comments, 0 password-protected posts, 1 body
using block markup. No recipe plugin, no JSON-LD, no microdata, no `_wp_old_slug`. Of the 231
published posts, 229 segment into at least one ingredient group, 2 do not, 12 carry a
`list-in-steps` diagnostic.

## Decisions

### Where the complementary metadata lives (#11): split by use

- **Gram frontmatter**: what a reader of the recipe consumes (below).
- **`<slug>.review.json`**, next to the recipe: the `ConversionReview` (the declarations a human
  edits together with the recipe) and the WordPress provenance: `wp_id`, the historical URL and
  permalink path, post date and modification date with time (GMT), category and tag slugs, the
  featured attachment id, the dropped meta keys.
- **`manifest.json`**: the corpus index: one entry per written item with its WordPress id, kind,
  slug, historical URL, the paths of its files and the SHA-256 of each as last generated.
- **Reports**: the toolchain and faithfulness status, losses and counts. Status is not stored in
  the review: a manually corrected review must not change when the check reruns.

### Frontmatter (#5): keys Gram knows, keys astro-gram hides, and the JSON-LD dates

Gram 1.6.2 knows `title, description, tags, category, author, source, date, lastUpdated, makes,
notes, portions, densities, language` (`canonicalFrontmatterKeys()` of `@gram-lang/kitchen`).
astro-gram hides `image, image_alt, slug, prep_time, cook_time, total_time` from the rendered
byline and prints every other unknown key; it also reads `published` and `updated` for the
JSON-LD `datePublished` and `dateModified` (an ISO 8601 date or date-time). Gram 1.6.2 does not
know these two keys and accepts them without a warning (#31; a unit test of
`test/unit/gram/frontmatter.test.ts` runs them through the official toolchain). The generator
therefore writes, in this order and only when the source has the value:

| Key | Value |
|---|---|
| `title` | post title |
| `slug` | WordPress slug (astro-gram entry id) |
| `date` | publication day (`YYYY-MM-DD`, local post date) |
| `published` | publication instant, quoted: UTC date-time `YYYY-MM-DDTHH:MM:SSZ` from `post_date_gmt`, or the local day when the GMT date is unset (`0000-00-00 00:00:00`) |
| `lastUpdated` | modification day (`YYYY-MM-DD`, local modification date) |
| `updated` | modification instant, quoted: UTC date-time from `post_modified_gmt`, or the local day; omitted without a modification date |
| `category` | first non-ignored category name |
| `tags` | tag names |
| `language` | the pack's code |
| `portions` / `makes` | from the ingredient heading, as today |
| `source` | `[historical URL]` |
| `image` | featured image, resolved to `images/<file>` (relative to the `.gram`), or the remote URL when not downloaded |
| `image_alt` | `_wp_attachment_image_alt` of the featured attachment, when present (an empty string is kept: it marks a decorative image) |

`permalink`, `wp_id`, `wp_categories`, `wp_tags` and `featured_image` leave the frontmatter
for the review file, which also keeps its own `published` and `updated` fields. `prep_time`,
`cook_time`, `total_time` are never written: the source has no authored durations. astro-gram#6
(still open) will be told that wordpress-to-gram writes `date`/`lastUpdated` and, for its JSON-LD,
`published`/`updated`.

Markdown documents (articles, pages, and the editorial article of a recipe) carry the same keys
where they apply (`title`, `slug`, `date`, `published`, `lastUpdated`, `updated`, `category`,
`tags`, `language`, `source`, `image`, `image_alt`).

### Distribution (#12): run from source

`package.json` gains `"wp2gram": "tsx src/cli/main.ts"`. No build step, no `bin`, CI unchanged.
A build comes with a publishable licence.

### Resume after a manual correction (#13): content hashes

- The manifest records, per file, the SHA-256 of the content the tool generated.
- On a rerun, an item is **kept (manual)** when any of its files on disk differs from its recorded
  hash (a missing file counts as a difference only if it was recorded). Its files are left
  untouched; the faithfulness check is rerun on the files read from disk (the `.gram`, the `.md`
  and the `review` field of the `.review.json`), and the report lists it. A hand-edited
  `.review.json` that does not parse is a reported error on that item, never a crash. The recorded hashes stay those of the last generation, so it stays
  detected as manual.
- A planned path that already exists on disk but is not recorded in the manifest (a non-empty
  `--out` without `manifest.json`, or a file added by hand) is never overwritten: the item is
  `kept (unrecorded)` and reported.
- A `manifest.json` that does not parse, or has an invalid shape, stops the run (exit code 1);
  it is never treated as empty.
- `--regenerate <slug>` (repeatable) overrides both rules for the named items.
- Other items are **new**, **updated** (generated content changed) or **unchanged**.
- An item in the manifest that is no longer in the export (or no longer published) is reported
  **orphaned** and never deleted.
- Media files follow the same rule.

### Scope of the corpus: published content only

Published posts and pages that are not password-protected. Drafts, private posts and protected
posts appear only as counts in the report: no title, slug or URL. Published posts that do not
segment as recipes become Markdown articles; pages become Markdown pages.

Password-protected posts (#10): `parseWxr` reads `wp:post_password`; `toPublishable` exposes
`passwordProtected: boolean` (never the password) and drops nothing else; the CLI excludes them.

### Media source: local first, download on request

- `--media <dir>`: a copy of `wp-content/uploads`; a planned file is copied from the path its
  upload URL has below `wp-content/uploads/`.
- `--download`: files not found locally are fetched from the site, sequentially, with the
  conventions' user-agent and a 30 s timeout per file. Off by default: no network by default.
- A file found in neither is a reported loss; the document keeps the remote URL.
- The fetcher is a port (`(url, { userAgent, signal }) => Promise<Uint8Array>`); unit tests use a
  stub, never the network.

## Approach: plan, then apply

Considered:

1. **Plan, then apply** (chosen). A pure `planCorpus(input)` takes the publishable document, the
   conventions, the generated drafts and the existing state (manifest, hashes of files on disk)
   and returns the operations: files to write or keep, media to copy or fetch, each with its
   status, plus the manifest and the reports. A filesystem adapter applies the plan. The dry run
   prints the plan.
2. **A writer with a `dryRun` flag.** Every resume branch would be tested on a disk, and the dry
   run could diverge from the real run. Rejected.

The core stays free of `node:fs`: reading the existing state and applying the plan are adapters.

## Corpus layout

Defaults, overridable through `SiteConventions.outputLayout`:

```text
<out>/
  manifest.json
  url-map.json              historical URL → corpus path, per WordPress id
  recipes/<slug>.gram
  recipes/<slug>.md         editorial article of the recipe
  recipes/<slug>.review.json
  recipes/images/<file>
  articles/<slug>.md
  articles/images/<file>
  pages/<slug>.md
  pages/images/<file>
  reports/migration.json
  reports/migration.md
```

The output is deterministic: no timestamps, stable ordering, so a rerun on the same input
changes nothing (`git diff` is empty).

## Components

- **#8 `postMetaOf(item, doc)`** builds `PostMeta` from a `PublishableItem`: term names, featured
  image from the allow-listed `_thumbnail_id` and its attachment's URL and alt text. `PostMeta`
  gains `modifiedDate` (local) and `featuredImage.alt: string | null`.
- **#5** `generateDraft` frontmatter as above; the faithfulness check's frontmatter lookups and
  their tests follow.
- **#7 `SiteConventions`** gains `userAgent`, `excludedSlugs` (left out of the corpus, counted)
  and `outputLayout`. The CLI builds the conventions from a JSON config file (`--config`): pack
  code, ignored categories, excluded slugs, user-agent, layout, site hosts. The site's base URL
  comes from the WXR.
- **#4** an `ImageResolver` built from the media plan (same names and collision suffixes) mapping
  an upload URL to its path relative to the document, and `localImageRefs(document)` listing the
  local references of a written document (used by the report to flag missing files).
- **#3** `planCorpus` and the reports: per item its kind, status, toolchain status, faithfulness
  error codes and details, losses, missing images; totals; drafts, private, protected, excluded
  and orphaned counts; dropped meta keys counted by key. JSON for tools, Markdown for humans.
- **#9** reading the existing state, the resume statuses, `--dry-run` and `--regenerate`.
- **#6 `src/cli/`**: `main.ts` with `parseArgs`; `inventory <wxr> [--config]` and
  `migrate <wxr> --out <dir> [--config] [--media <dir>] [--download] [--dry-run]
  [--regenerate <slug>]…`. Exit code 0 when the run completes, even with faithfulness errors
  (they are in the report); non-zero on unreadable input or a failed write.
- **#24** `htmlToLines` marks `<ul><li>` items as list items.
- **#23** the `fr` ingredient-line parser reads `c. à soupe` as a unit.
- **#2** a hand-written fixture for the fourth pilot shape (no source text).
- **#1** acceptance: with `WP2GRAM_WXR` and `WP2GRAM_PILOTS` (comma-separated slugs, never in
  the repository), run `migrate` into a temporary directory; each pilot is written with the
  toolchain clean and zero faithfulness errors; a second run is all `unchanged`; the corpus files
  hold no e-mail-like string or IP address. Failures report codes and counts only.

## Tests

Unit tests on hand-written fixtures for every component; `planCorpus` covers each resume status
without a filesystem; the filesystem adapter and the CLI get a few tests on a temporary
directory. The acceptance test above is opt-in.

## Delivery

Three lots on one branch `m3`, about 2,000 lines in all, one implementer per task from the first
line, chained by one coordinator, targeted tests per task and one full `npm run verify` at the
last task.

1. **Generator** (#24, #23, #2), ~300 lines. Independent of lot 2.
2. **Corpus and CLI** (#8, #5, #10, #7, #4, #3, #9, #6), ~1,500 lines.
3. **Pilots** (#1), ~200 lines plus the generator fixes the real pilots call for; docs (README
   usage, architecture, roadmap, CLAUDE.md commands).

Decision issues #11, #12, #13, #14 are closed with a comment pointing to this design.

## Calls settled after the builder check (designer's calls)

- **Identity**: an item is identified by its WordPress id, the manifest key. Its file name is
  `safeSlug` of its WordPress slug; `recipes/`, `articles/` and `pages/` are separate namespaces,
  pages are flat (no nesting by `parentId`). Two items of one kind resolving to the same file
  slug: the later one in export order gets `-<wp id>`, and the report lists it. `--regenerate`
  accepts a WordPress id or a file slug.
- **Shared uploads**: media are planned per kind directory, as `planMedia` does today; an upload
  used by two kinds is copied into each. A media file is a manifest entry of its own (path and
  hash), under the same kept/updated/unchanged rule.
- **Reruns with other media flags**: a media file already in the corpus with its recorded hash is
  a source in its own right, so a rerun without `--media`/`--download` still resolves it locally
  and the documents do not churn. "A second run is all unchanged" holds for the same input,
  whatever the media flags, once the files exist.
- **Recipe or article**: a published post that segments into at least one ingredient group is a
  recipe. A draft the official toolchain rejects is still written as `.gram`, its toolchain
  status reported as failed; it is never demoted to an article (valid and faithful stay two
  reported statuses). Generation and the toolchain run before `planCorpus`, which receives the
  checked drafts. `recipes/<slug>.md` is written only when the article has content.
- **The item is the unit of resume**: editing any one of its files keeps all of them, reported
  once as `kept (manual)`. A recorded file deleted by hand counts as a manual change (the
  deletion is kept). `url-map.json`, `manifest.json` and the reports are not hashed: they are
  rewritten on each run (the dry run only prints them).
- **Documents and their images**: `.gram`, its `.md` and the kind's Markdown documents all
  reference `images/<file>` relative to their own directory. `source` is the historical URL for
  every kind. `url-map.json` covers every written post and page, nothing excluded.
- **#24**: `Line` gains `listItem: boolean`, set for the lines of an `<li>`; `isListItem` in
  `segment` reads it as well as a typed bullet. The line text is unchanged, so the existing
  fixtures segment as before; a new `<ul>` fixture segments its items as ingredient lines.
- **#2**: the fourth pilot shape of `docs/vision.md`, pastry with editorial content; the expected
  outcome is a faithful recipe plus its editorial article.
- **Lot order**: lot 1 runs first on the branch, lot 2 builds on its state; both touch
  `generate` only through their own issues.

## Left to the builder

Type and function names beyond those above, the shape of the config file and of the report
entries, the task split inside lot 2, fixture shapes.

## Out of scope, with verdicts

- Recipe plugin and JSON-LD sources → #15 (Later).
- AI-assisted extraction → #16, #17 (Later).
- Second language pack → #18 (Later).
- Non-Celsius temperatures → #19 (Later).
- Typed compiled-model access → #20 (Later).
- Comment bodies in the corpus → #21 (Later).
- Git corpus or Mealie as source of truth → #22 (Later).
- Three-way merge of corrections → no issue: only worth it if the generator keeps changing after
  corrections start; the report lists the kept items, which shows when that happens.
- Drafts in the corpus behind a flag → no issue: excluded by decision.
- astro-gram#6 → a comment there stating the keys wordpress-to-gram writes (other repository).
