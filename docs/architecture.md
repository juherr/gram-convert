# Architecture

This describes the system architecture. Track planned changes and progress in [GitHub Issues](https://github.com/juherr/gram-convert/issues) and [Milestones](https://github.com/juherr/gram-convert/milestones).

## Pipeline

```text
WXR export + media
  → inventory and classification   (recipes, articles, pages, media, comments)
  → extraction                     (today: the post HTML; target, by source priority:
                                     recipe plugin, JSON-LD, HTML, AI-assisted, human)
  → Gram generation                (.gram sources)
  → official validation            (@gram-lang parser, kitchen, format)
  → faithfulness check             (the recipe against its source)
  → corpus and reports             (manifest, URL mapping, migration reports)
```

The extraction priorities are the target architecture: the WordPress path implements the HTML
source only. Recipe-plugin data and JSON-LD (#15, deferred) and AI-assisted extraction (#16) are
planned; `import-jsonld` already reads JSON-LD outside the WordPress path (`gram-convert`).

Each stage records what it could not handle, so losses and ambiguities reach the reports instead
of disappearing.

## Boundaries

The intent is hexagonal:

- **Core**: works on extracted lines (`Line[]`) and on Gram's compiled model. There is no
  intermediate recipe model; Gram is the domain model, through the official packages.
- **Adapters**:
  - WXR (reading the WordPress export);
  - filesystem (media, output corpus, originals);
  - language pack (language-specific parsing of quantities, ingredients, durations);
  - site conventions (categories, permalink, user-agent, excluded slugs, output layout);
  - CLI (`packages/wordpress/src/cli/`): arguments, config file, and the filesystem and HTTP adapters of `migrate`;
  - `gram-convert` (`packages/cli/src/`): the generic command, its filesystem `ModuleHost`, and the
    adapter packages it loads by name at run time.

The core (everything outside the two CLIs, `packages/wordpress/src/cli/` and `packages/cli/src/`) never
imports `node:fs`: reading the existing corpus, copying or fetching media, writing files and reading `@use`
modules are adapters passed to it.

The source tree is one npm workspace per package of ADR-0001 (`docs/adr/`): `packages/core/src/` (toolchain and
compiled-model reads), `packages/import-core/src/` (source-neutral authoring: `SourceMetadata`, the
frontmatter writer, the language packs, annotation), `packages/import-text/src/` (the `Line[]` engine:
segmentation, generation, the faithfulness check), `packages/import-html/src/` (HTML to `Line[]`),
`packages/wordpress/src/` (WXR, privacy, site conventions, media, corpus, CLI),
`packages/export-schema-org/src/` (a compiled recipe to a Schema.org `Recipe`, ported from astro-gram) and
`packages/cli/src/` (the generic `gram-convert` command). Each package declares
its own dependencies and reaches another one only through its name and public entry point
(`src/index.ts`); its `exports` give the built `dist/` and, under the `source` condition, the
sources, which `tsx`, Vitest and `tsc --noEmit` use, so nothing in the repository needs a build
but `npm pack`. `test/package/built.test.ts` runs the other side: a clean `tsc -b`, then the
built `wp2gram` under plain Node, compared with the sources (inventory, a migrated corpus byte for
byte, exit codes 0, 1 and 2). `test/package/install.test.ts` packs every package (`npm pack -w`), then, for `core`,
`import-text`, `import-html`, `wordpress`, `export-schema-org` and `gram-convert`, installs that package and the tarballs of its
internal closure (computed from the manifests) into a fresh project under the system temporary
directory, with an empty npm cache and no `node_modules` above it; external dependencies come
from the registry at their pinned versions. It checks `npm ls --all` (nothing missing, extraneous
or invalid, no forbidden package: no HTML or XML parser under `core` and `import-text`, no WXR
parser under `import-html`), then runs a real conversion through the public entry point
(`runToolchain`, `importText`, `importHtml`) or the `wp2gram` bin (inventory, migrate, exit
codes 1 and 2 on the WXR fixtures, with the same messages) and compares it with the same call on
the sources. What it guarantees: a package works once installed together with the tarballs of the workspace
packages it depends on, which the consumer provides, since they are not published. It does not
guarantee that one tarball installs alone, and an install from an npm registry will be checked
separately when the packages are published. For each library (`core`, `import-text`, `import-html`, `export-schema-org`), a TypeScript
consumer in its own installed project type-checks against the published declarations (`skipLibCheck: false`, no `source` condition),
with `@ts-expect-error` lines proving they are real types. `export-schema-org` is installed with `core` and
exports every exporter fixture through its entry point (no import package, HTML or XML parser, Astro or AI SDK
under it); `gram-convert` is installed twice: with `export-schema-org` next to it, its bin gives the
sources' output and exit codes (0, 1, 2), and alone, it exits with 3 (`adapter-missing`). npm retries the registry (4 retries, 60 s timeout), an install
failure is reported apart from a failure of the packages' code (its cause is the registry, the
network, npm or a manifest), and every child process has a timeout. Their entry points re-export whole
modules (`export *`) for now; each package's public contract is narrowed to explicit exports
when its adapter is stabilised. The generator and the check
receive the source's `Line[]` and its `SourceMetadata`; they never parse HTML nor read WordPress
data, which `packages/wordpress/src/post-meta.ts` normalises (dates as days and UTC instants, the chosen
category, the featured image) while keeping WordPress ids for the provenance.

Nothing specific to one blog lives in the core: it comes in through the language pack and the
site conventions. Both ports are explicit arguments of the functions that need them; there is no
module-level default and no engine factory.

## Language pack

`LanguagePack` (`packages/import-core/src/language/types.ts`) holds everything that depends on the language of the
posts. Two packs implement it: French (`fr`, `packages/import-core/src/language/fr/`) and English (`en`,
`packages/import-core/src/language/en/`, #18). No word of either language lives outside its pack's directory, and core
messages (notes, reasons, error details) are in English.

- **Functions**: ingredient-line parsing (`parseIngredientLine`, `quantityBefore`,
  `statesQuantity`), section titles and yields of an ingredient heading (`sectionTitle`,
  `yieldOf`), instruction leads, number parsing, unit-word comparison, list splitting, the
  alternatives a name offers (`alternatives`, the rule behind the `alternative` issue), where a
  name puts its head noun (`headFirst`: French "chocolat noir", English "dark chocolate", so the
  shorter phrases a step may use are prefixes or suffixes), word reordering and plural variants,
  and the content words and stemming used to match aliases.
- **Vocabulary** (`LanguageVocabulary`): data the core composes into its own patterns, such as
  duration units, range and alternative words, passive-timer, back-reference and rate patterns,
  and the words that link an ingredient mention to its quantity, and the line predicates that
  read the text after the last step (`instruction`, `firstPerson`, `editorialLead`). Fields
  name what they mean in the algorithm (`passiveTimer`, `ratePer`), not how they are written.

Typography is normalised in one place, `normalizeTypography` (`packages/import-core/src/text/typography.ts`):
no-break and narrow no-break spaces become spaces, `’` becomes `'`. Pack functions apply it to
their input, and the core applies it on both sides of every comparison between the source and
the Gram or article text.

## Site conventions

`SiteConventions` (`packages/wordpress/src/site/conventions.ts`) holds what a blog decides for itself rather than
its language: its `LanguagePack`, the category slugs left out of the generated categories
(`uncategorized` by default) and the permalink a post should have (`/%postname%/` by default).
`siteConventions(language, overrides)` fills in the WordPress defaults.

It also holds the user-agent of downloads, the WordPress slugs left out of the corpus
(`excludedSlugs`) and the output layout (the directory of each kind, of images and of reports).
The CLI builds it from a JSON config file (`siteConfigFrom`, `packages/wordpress/src/site/config.ts`), which also
names the site hosts whose images belong to the site (the export's host by default).

Images are resolved through an `ImageResolver`, `(url) => string | null`, passed to
`generateDraft` and `checkFaithfulness` rather than built from hosts and layout; `migrate`
builds it from the media plan and the files actually acquired (`imageResolverFor`,
`packages/wordpress/src/media/resolve.ts`): an image present in the corpus resolves to `images/<file>`, any other
keeps its remote URL.

## Extraction and generation

- `extract/segment` splits a post's lines into an intro and ingredient groups (heading,
  ingredient lines, instructions), with diagnostics for posts it cannot read as a recipe.
  `html/lines` records the kind of the nearest list around each list item (`list`: `ordered`
  or `unordered`). An ordered list right after an unordered ingredient list, with or without
  an emphasised method heading between them, ends the ingredient list when no line of its run
  starts with a quantity, at least one line is an instruction whose first word is followed by
  its object (`instruction` and `instructionObject`: `Verser dans un moule`), and every line
  reads as a sentence or every line is an instruction (`Enfourner` alone counts then). A
  numbered ingredient list, or a run whose signals disagree, stays where it was; when one of its
  lines still reads as a sentence or an instruction (`Sucre.`, `Beurre fondu`), the list is
  returned in `listKindAmbiguous` and becomes a `list-kind-ambiguous` diagnostic of the draft,
  once per list, with the number of its lines kept in the ingredients (nested sub-lists
  included) and its group (`ordered list of 3 lines after ingredient group 1`). A list whose
  step-like first item stays in the ingredients while a later part of its run reads as steps
  is still reported.
  A list left among the steps raises the `list-in-steps` diagnostic, except an ordered list
  that opens after a line outside a list (a method heading) and reads as steps by the same
  test: it is steps already. A listed line that moves to the outro (below) leaves the
  diagnostic, which is dropped once it has no line left, so no line is both a list left in
  the steps and editorial text kept in them (`editorial-in-steps`). A list before any heading
  is read as the ingredient list and raises `list-without-heading`; a post without any group
  raises `no-ingredient-group`. Each segmentation diagnostic carries its lines, for the
  generator's notes only, and a `detail` without recipe text (`list of 2 lines in the steps of
  ingredient group 1, method lines 3-4 of 5`). The generator turns `list-in-steps` and
  `list-without-heading` into diagnostics of the draft, reported like `list-kind-ambiguous`,
  and `no-ingredient-group` into a `DraftFailure`, a blocking item error: classification
  reads a post as a recipe only when the same segmentation finds a group, so a recipe never
  carries it, and an article or a page is never reported for it.
- What the ingredient line parser could not read with certainty (its `IngredientIssue`s:
  `possible-list`, `no-quantity`, `alternative`…) goes to the generator's notes, and, through
  the draft's `ingredientIssues`, to the `ImportResult` of `importText` and `importHtml`: one
  `info` diagnostic per issue, coded `ingredient-<issue>` and located on the input line the list
  line comes from: `segmentPost` reads a copy of each input occurrence, records its position on
  that copy and carries it to every line it derives (a bullet stripped, a glued heading split),
  and `sourceIndex` reads it, so no line is searched for, a line object given twice is located
  per occurrence, and a later segmentation of the same lines changes no earlier position. They change neither status, nor the
  review.
- Text after the last step is split off the last group's body into an **outro** when it reads
  as editorial: a note, a variant, a serving suggestion, an aside. Lines are read from the end,
  and each one is:
  - a **step** when it is an item of an ordered list, or asks for an action (an infinitive
    lead, an imperative, a duration) without any editorial signal;
  - **editorial** when it opens with an advice or variant lead (`advicePrefix`,
    `editorialLead`) and the text after that lead neither asks for an action nor states a
    number, or when, without asking for an action, it carries a first-person marker and no
    number (a temperature, a duration, a quantity), follows
    a notes, tips or variants heading (the lead alone, a colon at most after it), or is a
    whole-line parenthesised aside without a number. In the text after a lead, an infinitive
    preceded by a short run of adverbs or a negation (`instructionModifier`: `ne pas`, `bien`,
    `toujours`…) asks for an action too;
  - **ambiguous** otherwise: an editorial lead followed by an action or a number (a
    temperature, a duration, a quantity), a first-person marker with an action or a number
    (under a notes heading too), another editorial signal with an action, neither
    signal nor action, or only a weak signal, with or without an action: an emphasis the steps
    above do not carry, or a paragraph after an ordered list of steps. A weak signal alone never
    moves a line.

  A notes heading moves with the editorial lines after it, but a line after it that asks for an
  action is ambiguous: a tip line between steps (`Astuce : …`, `Pour une version …`) moves
  nothing after it. The reading stops at the first step or ambiguous line; an ambiguous one
  stays in the method and is returned as `trailingAmbiguous`, with its place in the method
  (`method line 9 of 9`). The first line of the body never moves, so the last group keeps a
  step. When that line does not read as a step and it is left last, because every line after
  it moved or because it is the only line of the method, it is reported the same way
  (`trailing-text-ambiguous`, `method line 1 of 1`: the method is that line alone).
- `extract/inventory` builds content-free statistics over a WXR document: counts, public slugs
  and public permalinks only, plus category names with their e-mail addresses redacted.
- `gram/annotate` marks durations, temperatures and ingredient mentions in the instruction text.
  A list line offering alternatives (`200 g de beurre ou margarine`) stays one ingredient, and a
  step may name it by either alternative: the first mention of any of them in reading order
  takes the quantity (`@beurre ou margarine:margarine{200 g}`), and the first later mention of
  each other alternative becomes an unquantified reference (`@&…:beurre{}`), so the quantity is
  counted once; a phrase both alternatives share stays text, as any repeated mention does, and
  so does a mention whose text contradicts the list quantity (`300 g de beurre`). An
  alternative written elided (`pâte feuilletée ou brisée`) is also read completed (`pâte
  brisée`), longest first. An alternative's phrase that another list line names too (`beurre` beside
  `beurre demi-sel`) anchors neither line, and a shorter phrase of a name is no anchor when an
  alternative of another line names it. Every mention reader of the generator and of the check
  (`mentionsOf`, `mentionSpans`, `sharesMentionPhrase`) reads the alternatives the same way, so
  the shared-method ambiguity index holds both names.
- `gram/generate` produces the deterministic draft of a post: the Gram source with its
  frontmatter, the editorial article in Markdown, and the `ConversionReview` that declares every
  rewrite, interpretation and line moved to the article. Source text is written literally: the
  article escapes Markdown and HTML syntax, and lines holding Gram-reserved characters or links
  move to the article. The outro closes the article, each of its lines declared moved
  (`editorial text after the last step`); an ambiguous closing line stays a step and becomes a
  `trailing-text-ambiguous` diagnostic of the draft.

  Each ingredient group of a recipe with several becomes a section titled after its heading,
  its quantities placed on the mentions of its own steps. When every list comes first and one
  method serves them all (`sharedMethod`), that method is the last group's, and each group
  still keeps its section: an earlier group holds a single declaration line with its
  quantities. In the method, a mention of an ingredient declared before it becomes an
  unquantified reference, `@&<declared name>:<written word>{}` (the alias dropped when it is
  the name), which Gram counts in no total. The last group links its own ingredients as usual,
  except one another group lists too, or by a phrase a mention may use: its quantity goes on
  the one method mention whose text states it, or else on a declaration line opening its
  section, before the method. A mention naming list lines of different ids stays text. When
  several groups declare the mentioned id, the mention references it only when its text states
  the quantity of exactly one of those declarations (`statedDeclaration`); reading order is no
  evidence, and the mention otherwise stays text, each declaration recorded. The
  review records the reading (`interpretations`: the group headings read as groups kept as
  sections), and each list line declared or left as text this way, as
  `SHARED_METHOD_AMBIGUOUS`. Every other layout is generated as before.

## Faithfulness check

`checkFaithfulness` (`packages/import-text/src/faithfulness.ts`) compares a draft with its source post. A
recipe the official toolchain accepts is not necessarily faithful: the toolchain status and the
faithfulness errors are reported apart. Every difference the review does not declare is an
error, under one of 25 codes, checked in this order:

- **toolchain**: `gram-parse-error`, `gram-not-formatted`, `gram-warning` (unless the review
  accepts its code; `generateDraft` compiles its own Gram and accepts `DAY_OVERFLOW`, schedule
  advice on a long rest, with its reason, and no other warning);
- **ingredients**: each list line is paired with a usage of its quantity (`ingredient-missing`,
  `ingredient-mismatch`, `note-not-in-source`, `ingredient-added`, `alias-unrelated`,
  `quantity-contradicts-text`), a mention left as text must not state demonstrably more than
  every list line whose name holds its head noun (a line named exactly as the mention winning
  over one stating a kind it does not write), in the same unit (`mention-contradicts-list`; the same
  `contradictingQuantity` rule, through `contradictedTextMentions`; a quantity in another unit
  cannot be compared and is the generator's non-blocking `mention-quantity-uncompared`
  diagnostic), a mention shortening a name that states a kind must not sit next to a variety
  word naming another kind ("le sucre glace" linked to "sucre en poudre":
  `qualifier-contradicts-name`, the `contradictingQualifier` rule the generator also follows;
  another name of the same kind, the pack's `sameVariety`, is no contradiction: "le sucre
  semoule"),
  and each ingredient group stays in a section of its own with its
  own steps (`group-split`, `groups-merged`, `group-without-steps`). When every list comes
  first and one method serves them all (the segmentation's `sharedMethod`), a list line's
  quantity placed on a method mention another group may own, its id or a phrase naming it being
  listed by another group, is `ingredient-cross-group`, unless that mention is the only one of
  the method whose text states the quantity. In such a method, a group whose ingredients all
  sit on a declaration line is not `group-without-steps` when each of its list lines is
  referenced (`@&`) by a later method step or recorded in the review's `interpretations` as
  `SHARED_METHOD_AMBIGUOUS`. A reference of an id several groups declare counts for a
  declaration only when its text states that declaration's quantity and no other's
  (`statedDeclaration`, the generator's rule). The details say what to place: an
  `ingredient-mismatch` on a "+" line names the part no usage or total of usages holds (its
  position, amount, unit and what it counts), and a `group-without-steps` names the list lines
  no later step references in a shared method, every line of the group otherwise;
- **timers**: a duration pointing back to one already timed is not timed again
  (`timer-back-reference`), and a duration per unit of mass or length is a rate, never timed,
  so it never counts in the total time (`timer-rate`);
- **lines**: every intro line, heading and instruction is found, in order, in the Gram text
  after the declared rewrites, in the article, in the frontmatter, or is declared interpreted or
  dropped (`line-missing`, `step-interpreted`, `step-moved-undeclared` for an instruction moved
  to the article without a declaration); Gram text no source line accounts for must be a
  declared addition (`text-added`). Outro lines belong to the article: one kept as a Gram step
  is `editorial-in-steps`, unless the review declares that reading as an interpretation, and one
  in the article needs its move declared, like an instruction (`step-moved-undeclared`);
- **yield**: a heading stating a yield leaves `portions` or `makes` in the frontmatter
  (`yield-missing`);
- **images and links**: every image is in the article, under its URL or its resolved file
  (`image-missing`), and every http(s) or relative link target survives, under its URL (the
  absolute one for a relative link) or the corpus path the link resolver rewrote it to, or is
  declared dropped (`link-missing`).

The report also lists where each source line was found, the images, and how many times each
rewrite applied.

The check reads Gram's compiled model from `@gram-lang/kitchen` 1.7.1 through its published
types, with no type assertion (#20): `packages/core/src/compiled.ts` and `packages/import-core/src/step-text.ts`
narrow tokens on their `type` and tell an ingredient from a piece of cookware with `tokenKind`
(neither carries a `type` in 1.7). A unit test reads both files' syntax trees (swc) and refuses
any type assertion there (`as`, `<T>`, `!`; `as const` allowed), so a Gram upgrade that changes
the model fails `npm run typecheck`.

## Corpus

`migrate` (`packages/wordpress/src/cli/migrate.ts`) plans, then applies:

1. Parse the export, take its publishable view (`toPublishable`) and classify it
   (`classifyItems`, `packages/wordpress/src/corpus/classify.ts`). Only published posts and pages without a password
   reach the corpus; drafts, private, password-protected and excluded items are counted in the
   report, with no title, slug or URL. A published post that segments into at least one
   ingredient group is a recipe; any other published post is an article; a page is a page. A
   draft the toolchain rejects is still written as a recipe, with its toolchain status reported
   as failed. File names are `safeSlug` of the WordPress slug, one namespace per kind; a second
   item with the same file slug gets `-<wp id>` and is listed in the report. A published item
   whose slug `safeSlug` refuses is never normalised into a path: it is left out, counted as
   `unsafeSlugs` and reported as an `unsafe-slug` diagnostic on its WordPress id (an item already
   excluded for an earlier reason keeps that reason). Per-item diagnostics (`ReportDiagnostic`,
   `packages/wordpress/src/corpus/report.ts`) reach `buildReport` through `Classification.diagnostics`, and through
   `ReportInput.diagnostics` for those found while generating (step 3), and through the
   open `diagnostics` of each `ReportItemInput` for what its generation found (a kept (manual)
   item, rechecked from disk, carries those its review records; see Resume below);
   `buildReport` sorts and counts them in one list. Resolved ones
   (`ReportItemInput.resolvedDiagnostics`) are listed only on their `ReportItem`, with a status.
2. Plan the media once per kind and acquire them (corpus, then `--media`, then `--download`);
   image URLs resolve to the files actually present.
3. Generate each item: the Gram draft, its editorial article and review for a recipe
   (`generateDraft`), a Markdown document for an article or a page (`markdownDocument`), and the
   WordPress provenance in the review file (`provenanceOf`). Documents carry astro-gram's
   frontmatter keys, each written only when the source has the value. Body links go through the
   link index (`linkIndex`, `packages/wordpress/src/corpus/links.ts`, pure), built before any item is generated from
   every corpus item's URL and main document (the entries `url-map.json` is written from) and
   from the links of the posts and pages left out. A link to a corpus item becomes that
   document's path relative to the linking `.md` (fragment kept toward a `.md`, dropped toward a
   `.gram` and reported as `link-fragment-dropped`; the query string is part of the compared URL, so a plain permalink `?p=<id>`
   resolves); a link to the blog with no corpus target, including any other query string, is
   kept and reported as `unresolved-internal-link` with the reason `excluded` or `unknown`; a
   link matching several corpus items (own links differing only by a trailing slash, the scheme
   or a `www.` alias) is never resolved to one of them, but kept the same way and reported as
   `ambiguous-internal-link`; an encoded `%`, `/`, `?` or `#` in a path segment never matches
   the character itself;
   uploads (below the site URL, or the channel link when the site URL is invalid) and other
   sites are left alone. Blog hosts are those the export names (channel link,
   site URL, items' own links), compared without scheme; `www.<host>` resolves only when the
   export names it, and is reported otherwise. A relative link is read against the linking
   post's own link (else the channel link) and resolved the same way; one with no corpus target
   is written as its absolute URL.
4. Run the official toolchain and the faithfulness check on each recipe.
5. Plan the corpus (`planCorpus`, `packages/wordpress/src/corpus/plan.ts`, pure) against the previous manifest and
   the hashes of the files on disk, then write it (`writeCorpus`, `packages/wordpress/src/cli/fs.ts`), followed by
   `manifest.json`, `url-map.json` and the reports (`packages/wordpress/src/corpus/report.ts`). The reports list
   `reviewItems`, derived from what they already carry: each faithfulness error, each cause of
   an item error (`ReportItemInput.failures`, a draft's `no-ingredient-group` included, else
   one `item-error`) and each toolchain
   failure (blocking: every item `isInError` holds for has one), each diagnostic, each
   `SHARED_METHOD_AMBIGUOUS` reading and each accepted warning of the item's review (not
   blocking; a kept (manual) item's are read from its review on disk), with its location and
   the fixed sentence of its code (`REVIEW_ITEM_CLARIFY`, typed over every review item code).
   `--dry-run` stops
   before writing and prints the plan.

Layout, with the default directory names:

```text
<out>/
  manifest.json
  url-map.json              historical URL → corpus path, per WordPress id
  recipes/<slug>.gram
  recipes/<slug>.md         editorial article of the recipe, when it has content
  recipes/<slug>.review.json
  recipes/images/<file>
  articles/<slug>.md
  articles/images/<file>
  pages/<slug>.md
  pages/images/<file>
  reports/migration.json
  reports/migration.md
```

**Resume by content hashes.** The manifest (`packages/wordpress/src/corpus/manifest.ts`) records, per item, its
WordPress id, kind, file slug, historical URL and the SHA-256 of each file as last generated,
and the same for each media file. On a rerun the item is the unit of resume:

- **kept (manual)**: a recorded file differs on disk (or was deleted). Nothing of the item is
  rewritten; the faithfulness check reruns on the files read from disk, and an unreadable
  `.review.json` is an error on that item, not a crash. The recorded hashes stay those of the
  last generation. The generator's diagnostics persist in the review (`review.diagnostics`,
  written by every generation, empty included; `Draft.diagnostics` is that same list): the kept
  item reports what its review records, a non-empty `resolution` closing a diagnostic, and never
  merges the run's draft into it. A list that is missing (a review written before the field, or
  none readable) or unreadable as a whole (`retainedDiagnostics`, `packages/import-core/src/review.ts`; one bad
  entry suffices, so none is dropped silently) falls back on the run's draft diagnostics of the
  item, all open, their detail suffixed by `RECOMPUTED_SUFFIX`; nothing is written. Link
  diagnostics are computed on every run from the source, kept item or not.
- **kept (unrecorded)**: a planned path exists on disk but the manifest does not record it; it
  is never overwritten.
- **new**, **updated**, **unchanged** otherwise; only files whose content changed are written.
- `--regenerate <id|slug>` overrides both kept rules for the items it names: their files are
  generated afresh, the review included, so hand-edited readings, accepted warnings and
  diagnostic resolutions are not carried over (a diagnostic's positional detail may shift
  between two drafts, so a resolution matched by code and detail could close the wrong one).
- An item of the manifest no longer in the export is reported **orphaned** and never deleted.
- A `manifest.json` that does not parse, or has an invalid shape, stops the run (exit code 1)
  before anything is written.

The output is deterministic: no timestamps, export order, JSON indented by two spaces. A second
run on the same input leaves every item `unchanged` and every file other than the reports
byte-identical; the reports differ only by the statuses they record.

**Exit codes** of `wp2gram`: 0 when the run completes, even with faithfulness errors (they are in
the report), 1 on any input, config, manifest or write error, 2 on invalid usage.

Published bodies are copied as published: the privacy rules below filter what the export holds
around the content, not the text an author chose to publish.

## Privacy

`parseWxr` returns the raw document (`WxrDocument`): unfiltered, it keeps author logins and
e-mails, commenter e-mails, URLs and IP addresses, comment bodies and meta, and every postmeta
key. It lives in memory only. Anything written to an output goes through
`toPublishable(doc, options?)` (`packages/wordpress/src/wxr/privacy.ts`), which returns a separate type,
`PublishableDocument`, built field by field so that a field added to the raw types later never
reaches it by accident.

- **Authors**: the login and e-mail are dropped; the display name is kept as the public byline.
  Items carry `creatorDisplayName` (`null` when the export lists no such author) instead of the
  creator's login.
- **Comments**: no body and no commenter identity. Each comment keeps its id, a pseudonym, its
  GMT date, its parent comment id and its approval status. Publishing filtered comment bodies is
  tracked in [#21](https://github.com/juherr/gram-convert/issues/21).
- **Commenter pseudonyms**: the identity key is the commenter name, trimmed, NFC-normalised and
  lowercased, so `Jane` and ` jane ` are one commenter (and every anonymous comment shares one
  pseudonym). Two modes:
  - default, `commenter-<n>`: commenters are numbered by first appearance in document order
    (items, then their comments, in export order). The same export always yields the same
    pseudonyms; they cannot be reversed and need no secret, but they change when comments are
    added or removed earlier in the export.
  - with `salt`, `commenter-<8 hex>`: the first 8 hex digits of an HMAC-SHA256 of the identity
    key, keyed by the salt. Pseudonyms stay stable across exports. The salt is a secret supplied
    by the caller; an empty salt is refused, since a known key lets anyone recompute the
    pseudonym of a public name.
- **Post meta**: an exact-key allow-list, no prefixes. The default (`DEFAULT_META_ALLOW_LIST`)
  is `_thumbnail_id`, `_wp_attached_file`, `_wp_attachment_image_alt`, `_wp_old_slug`,
  `_yoast_wpseo_title`, `_yoast_wpseo_metadesc`, `rank_math_title` and `rank_math_description`;
  everything else (`_edit_last`, `_edit_lock`, `_wp_attachment_metadata`, `_oembed_*`, `_pingme`,
  …) is dropped. The `metaAllowList` option replaces the default list; spread the default to
  extend it. Each item lists its `droppedMetaKeys`, so the loss can reach the migration report.
- **E-mail addresses in published text**: an address the site published in an item's title,
  content, excerpt, allow-listed meta values or term names is replaced by `[e-mail redacted]`
  (`REDACTED_EMAIL`), and `mailto:` href attributes are removed, leaving the link text. Image
  names such as `photo@2x.jpg` are not addresses. The content, excerpt and meta values are also
  read as HTML: an address written with entities (`cook&#64;example.test`) or split across
  inline markup (`cook<span>@example.test</span>`, joined where `htmlToLines` joins text) is
  replaced in the source, the markup and every other character left as written, and entities
  decoded once. Titles and term names are plain text: `parseWxr` decodes
  every HTML5 character reference in them once, as parse5 decodes body text (`entities`,
  `DecodingMode.Legacy`), so `cook&commat;example.test` reaches the redaction as an address,
  `&amp;#64;` becomes the literal text `&#64;`, and no markup is parsed. Since a renderer would
  show that `&#64;` as `@`, the address pattern also accepts an `@` (`&#64;`, `&#x40;`,
  `&commat;`), a dot (`&#46;`, `&#x2e;`, `&period;`), and in the local part or domain a `+`
  (`&#43;`, `&#x2b;`, `&plus;`) or `-` (`&#45;`, `&#x2d;`) written as a reference, the numeric
  ones with or without their `;` but never run on into a longer number (`&#460;`, `&#x2e5`),
  the named ones with their `;`, each encoded once or more through `&amp;`, without decoding
  anything. A media name stays one whatever form its dot takes (`photo@2x&#46;jpg`); a letter
  or any other character written as a reference is not recognised there. The
  frontmatter writes that plain value; a term's redactions count on every item carrying the term. Each item
  counts its `redactedEmails` (occurrences, `mailto:` targets included); the migration report
  adds a loss on the item
  (`<n> e-mail address(es) redacted`) and the `emails:redacted` total, never the address. The
  alt text of a featured image is written in the frontmatter of the item that uses it, so its
  redactions count on that item, and on each item when several share the attachment. Since
  the faithfulness check reads the same publishable view as the generator, the placeholder is on
  both sides and raises no error.

The acceptance test (`test/acceptance/real-export.test.ts`) checks the publishable view of a real
export, item bodies and excerpts left aside: no e-mail-like string, no IPv4 or IPv6 address, no
raw e-mail or IP of the export, and well-formed pseudonyms that match no commenter name.
`test/acceptance/pilots.test.ts` runs `migrate` on that export into a temporary directory, with
the pilot recipes named by `WP2GRAM_PILOTS`: each is a recipe with a clean toolchain and no
faithfulness error, a second run is all `unchanged`, and no corpus file, bodies included, holds
an e-mail-like string or an IP address.

## Layout

```text
packages/            npm workspaces (ADR-0001), published as @gram-convert/*, built with `npm run build` (tsc -b)
  core/src/          result (diagnostics, losses), toolchain, compiled (reads of Gram's compiled model)
  import-core/src/   metadata, frontmatter, language/ (types, index, option, fr/, en/), text/ (typography,
                     edit-distance), annotate, list-items, contradiction, attribution, step-text,
                     review, result
  import-text/src/   line, segment, leaves-gram, generate, faithfulness, import (importText)
  import-html/src/   lines, import (importHtml), adapter (gram-convert import html)
  wordpress/src/     wxr/, site/, post-meta, inventory, media/, corpus/, paths, cli/ (wp2gram)
test/                unit and acceptance tests of every package, synthetic fixtures
```

## Provenance of the code

The first modules are ported from `carnet-de-saveurs/migration`, an earlier migration tool written
for a single blog. Only its generic parts are ported, with synthetic tests; its blog-specific
content, fixtures and URLs stay out of this repository. M2 ported its segmentation, inventory,
annotation, generation and faithfulness check, with the French specifics moved into the `fr`
language pack and the blog's choices into the site conventions.

## Structured import (`import-jsonld`)

`packages/import-jsonld/` imports a Schema.org `Recipe` in JSON-LD (ADR-0001 *Unstructured and
structured import*, #15), with no `Line[]`: what the source states is mapped, never re-inferred.

- `read` (`readJsonLd`): the first `Recipe` of the document (at its root, in an array or a
  `@graph`; `@type` with or without the `schema.org` prefix), each value with its JSON Pointer.
  It reads compact Schema.org, not expanded JSON-LD: `@context` is not processed, so a term a
  context aliases or a property written as a full IRI is an unmapped property (a loss), not read
  as the Schema.org property; full expansion is deferred.
  Instructions are a text (one step per line), strings, `HowToStep`s (`text`, else the
  `HowToDirection`s they hold, else `name`) and `HowToSection`s; a `HowToTip` is kept apart.
  What it cannot carry is a located loss: a property it does not map (`nutrition`,
  `aggregateRating`…), a step `name` that says more than the start of its text, a step `url`
  or `image`, a `position` the reading order does not carry, any other key of a step, a section
  or a tip, any property of an author or image node but its `name` or `url` (`sameAs`,
  `caption`…), the children of a step whose `text` does not already say them (`shadowedByText`; the
  text wins), the name of a nested section (Gram sections do not nest; its steps stay in the enclosing
  one), an unreadable value. Temporary until Gram ships a library reader (gram#468): the Gram
  CLI's reader is internal to `gram import`.
- `map` (`mapJsonLdRecipe`): each section keeps its name (an untitled run of steps after a
  section opens an untitled `##` section); step texts are annotated by `import-core`
  (temperatures, durations, then `linkIngredient` over every step in reading order); a step
  Gram cannot hold goes to the article, and a named section whose every step goes there takes
  its name there too, as a heading above them; a
  `recipeIngredient` no step names is declared in a leading step (`noGrouping` loss), one
  `import-core` cannot write in Gram markup is kept in the article (`reservedCharacter`), a "+"
  quantity no step states is a loss (`plusQuantity`). The caller's `SourceMetadata` wins over the
  source (`overridden` loss); dates are a day or a zoned date-time (`notIsoDate` otherwise);
  `recipeYield`'s first whole number is `portions` and its first other text `makes`, as written
  (nothing is collapsed on a shared number: "6" and "6 tartes" give both), any further value a
  loss; ISO 8601 durations are
  written component by component (`gramDuration`: `PT90M` stays `90 min`; years, months, weeks
  and zero are losses). `documentFrontmatter`'s extras carry `description`, `cuisine`, `author`
  and the three duration keys Schema.org export reads.
- `fidelity` (`checkJsonLdFidelity`): against the structured source, every `recipeIngredient`
  item paired with a usage of its id (amount and unit equal), every step text kept in order and
  in its section (after the review's rewrites, or in the article when the review moved it),
  the section names kept as an ordered sequence (untitled sections and repeated names included;
  a fully moved section's name in the article), every yield, duration and mapped property
  carried with its value (the image as the resolver maps it, each date as its day and its UTC
  instant), unless a reported loss locates that value. Ingredients are checked whatever loss
  their line carries (a placement or kept-in-the-article loss waives no amount, unit or usage);
  only a "+" quantity reported by its own `plusQuantity` entry is waived. Moved steps and the
  headings of fully moved sections are whole article blocks, found in source order, each once. Codes: `ingredient-missing`, `ingredient-mismatch`,
  `ingredient-added`, `step-missing`, `step-changed`, `step-moved`, `text-added`,
  `section-lost`, `section-added`, `yield-missing`, `duration-missing`, `property-missing`; the
  toolchain's `gram-parse-error`, `gram-not-formatted` and `gram-warning` decide `validity`; a
  parse error also leaves `fidelity` `unchecked`, since nothing could be compared.
- `import` (`importJsonLd(input, options)`): an `ImportResult` of format `jsonld`; `failed` for
  malformed metadata, a document that is not JSON (`jsonld-unreadable`), one without a recipe
  (`no-recipe`) or a recipe with neither ingredient nor instruction (`empty-recipe`).
- `adapter`: `gram-convert import jsonld`, with a required `--language`.

The WordPress path does not call it yet. The bodies and metadata of the two WXR exports
inspected hold no JSON-LD nor recipe-plugin data (which says nothing of JSON-LD a plugin or
theme injects only into rendered pages, nor of other exports), so the JSON-LD-first branch
(HTML as fallback, provenance) is deferred (ADR-0001, decision of 2026-12-19). Its acceptance
baseline is synthetic WXR fixtures; a real export carrying structured data is an additional
validation.

## Export and `gram-convert`

`packages/export-schema-org/` maps a compiled recipe to a Schema.org `Recipe`
(`exportSchemaOrgRecipe(recipe, options)`, an `ExportResult`). It is astro-gram's mapper, ported
at astro-gram 567f1d7 and read through Gram 1.7's types; it stays until Gram ships its own
(gram#7, ADR-0001 *Upstream retirement criteria*). It reads a `ComposedCompilationResult` (or a
plain compiled recipe) and never a file: composition is the caller's, through `core`'s
`composeRecipe(entry, host)` with the caller's `ModuleHost`. Only what the author wrote is
published, and every part of the recipe that the compiled model exposes and that does not reach
the JSON-LD is a loss (text Gram keeps as plain text, such as braces after a declaration, is not
told apart): frontmatter
issues (an unreadable duration, a `prep_time` without `cook_time`, a date without a zone, a list
where one value is expected), unread frontmatter keys (`unmapped`, or `needsOption` for `image`),
comments, retro planning, timer names, temperature and checkpoint notes, ingredient
preparations, cookware counts, the amount of a preparation reference (`&dough{400g}` shows
`dough`), the names declarations give (`->&dough`), the section titles of a flat step list and
those of a section with no step; a value an option
replaces is not a loss. Dates are ISO 8601 dates or date-times with `Z` or an offset between
-12:00 and +14:00 (stricter than astro-gram, which accepts a local date-time). An invalid option throws a
`SchemaOrgOptionError`, and `failed` is kept for a model a Gram helper cannot read. Image
resolution, page and step URLs, `<script>` serialization and rich-result checks are the caller's.
`test/unit/export/parity.test.ts` compares it with astro-gram's own output for every fixture under
`test/fixtures/schema-org/` and four option sets; each difference is listed there with its reason.

`gram-convert import <format> <file>` reads the file as UTF-8 text (`input-unreadable` when it
cannot) and hands it to the import adapter, which returns an `ImportResult`; the Gram goes to
stdout, the statuses and losses to stderr, and `--json` prints the whole result, article and
review included. An import adapter's option values are checked when it runs, after the file is
read.

`gram-convert export <format> <file.gram>` composes the recipe under its project root (the
nearest folder with a `.gram` entry, else the file's folder, with the `paths:` aliases of its
`.gram/config.yaml`). `composeRecipe` fails on any graph diagnostic and on any composition or
compilation diagnostic of severity `error`. The generic arguments (command, format, file, `--json`)
are checked before the adapter of `<format>` is loaded from a static table with `import()`, so a
usage error is exit 2 even without the adapter; its own options are then parsed strictly. An adapter exports
`gramConvertAdapter`, at `core`'s `CONVERT_CONTRACT`, with its own command-line options. Exit
codes: 0 exported, 1 unreadable input or `failed`, 2 invalid usage (an invalid option value
included), 3 adapter not installed, 4 adapter broken (it fails to load, misses a dependency, or
speaks another contract). `--json` prints the `ExportResult`, and on any other failure an envelope of the same shape
(`status: "failed"`, one diagnostic coded `usage`, `adapter-missing`, `adapter-broken` or
`internal-error`, no loss).
