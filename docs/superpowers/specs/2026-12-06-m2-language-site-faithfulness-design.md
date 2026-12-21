# M2 — Language pack, site conventions, faithfulness (design)

Date: 2026-12-06. Milestone M2 of the [historical roadmap](https://github.com/juherr/gram-convert/blob/244b0c1ed7608585999499795cc7e14ef36b181d/docs/roadmap.md). This dated design is retained as a historical record.

## Intent

M1 ported the blog-independent modules of an earlier, single-blog migration tool
(`carnet-de-saveurs/migration/src`, read-only, outside this repository). M2 ports the rest of its
conversion engine — ingredient-line parsing, post segmentation, inventory, Gram annotation, draft
generation and the faithfulness check — so that nothing in the engine is tied to one blog or to
French:

- French goes behind a `LanguagePack` port; the French pack lives in this repository.
- Blog-specific configuration goes behind `SiteConventions`, supplied by the caller. The
  configuration of the first application case stays in that blog's own repository.

Why: the vision requires a generic tool ("anything specific to a blog comes in as a parameter"),
and the faithfulness check is what separates a valid recipe from a faithful one, the core promise
of the MVP.

## Goals

- Port, behind the two ports: `site/ingredient-line.ts` (253 l.), `site/segment.ts` (175 l.),
  `site/inventory.ts` (124 l.), `gram/annotate.ts` (559 l.), `gram/generate.ts` (278 l.),
  `check/faithfulness.ts` (644 l.).
- A French pack (`fr`) tested on hand-written French.
- Synthetic tests for every ported module, including `inventory` (untested in the source).

## Non-goals

- No CLI, no output writer, no corpus or reports (M3).
- No second language pack.
- No porting of `localImageResolver` / `localImageRefs` (M3 output writer, already decided in M1).
- No change to the extraction algorithms' behaviour beyond what the ports require and the bug
  fixes listed below.

## Anti-goals

- Any content, URL, slug, name or fixture of the source blog in this repository, including in
  comments (the source's `segment.ts` comments cite real slugs and paraphrase posts: rewrite them).
  The source tests embed real excerpts and read 229 real fixture directories: they are rewritten,
  never copied.
- An intermediate recipe model. The ported modules work on `Line[]` and on Gram's compiled model.
  The per-line extraction results that already exist in the source (`SegmentedPost`,
  `IngredientGroup`, `IngredientLine`, `IngredientSpec`) are kept as they are: they describe lines
  and groups of lines of the source, nothing leaves the pipeline in that shape, and the output is
  Gram text. No new aggregate type is introduced.
- Inventing data: a missing quantity, duration, temperature, yield or ingredient stays missing and
  is reported (issue codes, review, faithfulness errors).
- A Gram parser of our own: the check reads Gram through `runToolchain` (official packages).

## Constraints

- Conventions of the repository: NodeNext with `.js` imports, `import type`, single quotes,
  semicolons, strict tsconfig, TDD, Vitest projects `unit` / `acceptance`, exact pinned versions.
- `@gram-lang/*` pinned at 1.6.2. The faithfulness check reads compiled-model fields through
  untyped casts (token `qty`, `unit`, `preparation`, `modifiers`, `alias`; timer `type`, `raw`,
  `minutes`; `registry.ingredients[id].is_intermediate`); they are kept, isolated in one place, and
  documented as tied to 1.6.2.

## Approaches (port boundary)

Three ways to draw the `LanguagePack` boundary were considered:

- **A. Data only**: the pack supplies word lists and patterns, the core holds every algorithm.
  A new language would be a table, but French grammar (inversion, elision, plural rule, verb
  endings) leaks into the core.
- **B. Functions only**: the pack reimplements the large algorithms too (`annotateDurations`,
  `linkIngredient`, …). A second language costs ~1,000 lines.
- **C. Mixed — chosen.** Grammar-bearing operations are functions of the pack; vocabulary is data;
  the algorithms (segmentation, annotation, pairing, generation) stay in the core. A second
  language would cost ~300-400 lines, with no guarantee the core needs no touch-up, since only
  French is tested.

Frontmatter: **A — a fixed, tool-owned key set** (chosen over per-site key renaming). The corpus
keeps one schema across blogs; a consumer that wants other names maps them itself.

## The `LanguagePack` port

`src/language/types.ts` defines the port and the language-neutral result types;
`src/language/fr/` implements French. The core receives the pack as a parameter (no singleton, no
registry).

Functions (grammar):

| Member | Source | Contract |
|---|---|---|
| `code` | generate :79 | BCP 47 tag written to the frontmatter (`'fr'`) |
| `parseIngredientLine(raw)` | ingredient-line | `IngredientLine` (raw, amount, unit, name, note, plus[], optional, issues) |
| `quantityBefore(text)` | ingredient-line :118 | quantity written just before a mention, or null |
| `statesQuantity(text, amount, unit)` | ingredient-line | the text before a mention states exactly that quantity |
| `sectionTitle(heading)` | generate :61 | heading without "ingredients of…", yield, colon |
| `yieldOf(heading)` | generate :42-53 | `{ portions?, makes? }` |
| `isInstructionLead(text)` | segment :53 | a line ending with a colon that opens instructions |
| `mentionsIngredients(text)` | segment :34 | a heading names an ingredient list |
| `contentWords(text)` | faithfulness :78 | normalised words without stopwords |
| `stem(word)` | faithfulness :93 | crude stemmer used for alias matching |
| `sameUnitWord(a, b)` | faithfulness :212 | two unit words are the same unit |
| `splitList(text)` | generate :152 | `a, b et c` → `[a, b, c]` |
| `turnedAround(name)` | annotate :262 | `poudre de X` ↔ `X en poudre`, with elision |
| `pluralVariant(word)` | annotate :283 | the other number of a word |
| `parseNumber(text)` | faithfulness :179, ingredient-line :137 | decimal comma and fractions |

Vocabulary (data, `RegExp` or word sets), all from `annotate`, `faithfulness`, `inventory`: duration
units and duration expression parts (numbers, ½¼¾, range words), passive-timer words, oven-off,
continuous action, advice prefixes, alternative gap, "for a size", bare duration aside, the two
timer back-reference patterns (with and without `les`, kept distinct as in the source), the rate
pattern (`TIMER_RATE` and `PER_UNIT` merged), the whole-list pattern, linking stopwords, unit
words, quantifiers, shape words, size adjectives, compound exceptions (`petits pois`), part words,
flavour words, seasoning verbs, conditional and exclusion markers, inventory's servings and
duration patterns.

The exact grouping of the vocabulary into fields is the builder's call, under two rules: a field
names what it means in the algorithm (`passiveTimer`, not `PASSIVE`), and no French word appears
outside `src/language/fr/`.

Language-neutral helpers move to `src/text/` (`withinOneEdit`).

Celsius stays a core assumption (Gram writes `°C`); noted in the backlog.

## `SiteConventions`

`src/site/conventions.ts`. Only what M2 consumes:

- `language`: the `LanguagePack` of the site;
- `ignoredCategories`: category slugs left out of `category` / `wp_categories` (default
  `['uncategorized']`);
- `expectedPermalink(baseSiteUrl, slug)`: see Interfaces below.

Images: `generateDraft` and `checkFaithfulness` take a resolver `(url: string) => string | null`
as a parameter instead of building one from hosts and layout. M3's output writer supplies it from
the media plan. Hosts and base URL are already `MediaPlanOptions` (M1).

The other fields named for the port — user-agent, excluded slugs, output layout — have no consumer
in M2 (the source uses them in its CLIs). They join `SiteConventions` with the M3 CLI; recorded in
the roadmap.

## Frontmatter (fixed key set)

Written by `generateDraft`, unchanged keys from the source: `title`, `category` (first category not
ignored), `language` (pack code), `source` ([link]), `permalink` (path of `link`), `published`,
`updated` (ISO GMT), `wp_id`, `wp_categories`, `wp_tags`, `featured_image` (resolved local file,
else URL). The source's `review.method` string (which names its own file path) becomes a neutral
constant (`'deterministic draft'`).

## Layout

```text
src/
  language/   types.ts (port + IngredientLine…), fr/ (index, ingredient-line, vocabulary…)
  site/       conventions.ts
  text/       edit-distance.ts
  extract/    segment.ts, inventory.ts
  gram/       annotate.ts, generate.ts (next to toolchain, step-text)
  check/      faithfulness.ts
```

## Tests

- `fr` pack: hand-written French lines covering every issue code and vocabulary entry.
- Core modules: through the `fr` pack, on hand-written HTML fixtures under `test/fixtures/html/`
  (two preparations, an intermediate preparation, yields, timers with back-reference and rate,
  images on `example.test`). The pilot shapes of the vision are written as synthetic look-alikes,
  never extracted.
- Faithfulness: one negative test per error code (21) plus a faithful end-to-end draft
  (`generateDraft` → `checkFaithfulness` with no errors).
- Acceptance (opt-in `WP2GRAM_WXR`): `buildInventory` on the real export, counts only, no content
  printed.

## Delivery

Slices of about 600 lines of code and tests, one implementer each, in order, chained by one
coordinator; targeted tests per slice, one full `npm run verify` at the end, followed by the
forbidden-content grep of M1 and the opt-in acceptance run. Indicative cut:

1. Port types, `text/edit-distance`, `fr` ingredient-line functions.
2. Rest of the `fr` pack (grammar functions and vocabulary).
3. `extract/segment` and `extract/inventory`, `site/conventions`.
4. `annotate`: temperatures and durations.
5. `annotate`: `linkIngredient`.
6. `generate`.
7. `faithfulness`: toolchain, pairing, groups, quantities.
8. `faithfulness`: timers, lines, yield, images; docs (architecture, roadmap, CLAUDE.md).

## Interfaces (settled after the builder check; designer's calls)

- **Passing the ports**: an explicit argument, never a module-level default.
  `segmentPost(lines, pack)`, `parseIngredientLine` through `pack`,
  `buildInventory(doc, conventions)`, `generateDraft(sourceHtml, meta, { conventions, resolveImage })`,
  `checkFaithfulness(input, { pack, resolveImage })`. No engine factory.
- **Post input of `generateDraft`**: the source's `PostMeta` is kept as the contract
  (`id, title, slug, link, postDate, postDateGmt, modifiedDateGmt, categories {slug,name}[],
  tags {slug,name}[], featuredImage {url} | null`). Building it from a `PublishableItem` (featured
  image from the allow-listed `_thumbnail_id`, term names) belongs to the M3 pipeline. `slug` feeds
  the review as in the source.
- **Permalinks**: the frontmatter `permalink` is the path of the post's actual `link` (data, not a
  convention). `SiteConventions.expectedPermalink(baseSiteUrl, slug)` (default
  `${baseSiteUrl}/${slug}/`, the `/%postname%/` structure) is what inventory compares links
  against; `baseSiteUrl` comes from the WXR document.
- **Inventory input**: the raw `WxrDocument`, in memory. Its output carries only counts and public
  permalinks, never private fields, so it does not need the publishable view (which might drop
  `_thumbnail_id` under a custom allow-list).
- **Messages**: notes, review reasons and faithfulness details stay in English in the core. Where a
  reason quotes a source word (the range word Gram misreads), the word comes from the match, not
  from a French literal in the core: the annotation reports which range word it replaced.
- **`slugify`** stays in the core: it is Gram's own id rule (`@gram-lang/kitchen`), and ingredient
  ids must match what the compiler derives.
- **Exports**: modules keep their exports (`markdownToText`, `aliasRelated`, `markdownLine`, …);
  `yieldOf` and `sectionTitle` are reached through the pack. `src/index.ts` is not extended in M2
  (the public API is decided with the CLI in M3).
- **Images in tests**: a hand-written resolver stub on `example.test` URLs; the faithfulness image
  and link checks keep the source's `](images/…)` form.

## Left to the builder

Field names and grouping of the vocabulary, private helper placement, fixture shapes, and the
split point inside `annotate` and `faithfulness` if the line counts call for another one.

## Out of scope, with verdicts (roadmap, no GitHub repository)

- `SiteConventions` user-agent, excluded slugs, output layout → roadmap M3 (CLI).
- Non-Celsius temperatures → backlog.
- A second language pack → backlog ("Later").
- Typed access to Gram's compiled model instead of casts → backlog, revisit on a Gram upgrade.
