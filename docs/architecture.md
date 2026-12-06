# Architecture

First draft; it will grow with the milestones of `roadmap.md`.

## Pipeline

```text
WXR export + media
  → inventory and classification   (recipes, articles, pages, media, comments)
  → extraction, by source priority (recipe plugin, JSON-LD, HTML, AI-assisted, human)
  → Gram generation                (.gram sources)
  → official validation            (@gram-lang parser, kitchen, format)
  → faithfulness check             (the recipe against its source)
  → corpus and reports             (manifest, URL mapping, migration reports)
```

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
  - site conventions (category and permalink rules today; user-agent, excluded slugs and output
    layout with the CLI).

Nothing specific to one blog lives in the core: it comes in through the language pack and the
site conventions. Both ports are explicit arguments of the functions that need them; there is no
module-level default and no engine factory.

## Language pack

`LanguagePack` (`src/language/types.ts`) holds everything that depends on the language of the
posts. French is the first pack (`fr`, `src/language/fr/`); no French word lives outside that
directory, and core messages (notes, reasons, error details) are in English.

- **Functions**: ingredient-line parsing (`parseIngredientLine`, `quantityBefore`,
  `statesQuantity`), section titles and yields of an ingredient heading (`sectionTitle`,
  `yieldOf`), instruction leads, number parsing, unit-word comparison, list splitting, word
  reordering and plural variants, and the content words and stemming used to match aliases.
- **Vocabulary** (`LanguageVocabulary`): data the core composes into its own patterns, such as
  duration units, range and alternative words, passive-timer, back-reference and rate patterns,
  and the words that link an ingredient mention to its quantity. Fields name what they mean in
  the algorithm (`passiveTimer`, `ratePer`), not how they are written.

Typography is normalised in one place, `normalizeTypography` (`src/text/typography.ts`):
no-break and narrow no-break spaces become spaces, `’` becomes `'`. Pack functions apply it to
their input, and the core applies it on both sides of every comparison between the source and
the Gram or article text.

## Site conventions

`SiteConventions` (`src/site/conventions.ts`) holds what a blog decides for itself rather than
its language: its `LanguagePack`, the category slugs left out of the generated categories
(`uncategorized` by default) and the permalink a post should have (`/%postname%/` by default).
`siteConventions(language, overrides)` fills in the WordPress defaults.

Images are resolved through an `ImageResolver`, `(url) => string | null`, passed to
`generateDraft` and `checkFaithfulness` rather than built from hosts and layout; the output
writer will supply it from the media plan. User-agent, excluded slugs and output layout join the
conventions with the CLI.

## Extraction and generation

- `extract/segment` splits a post's lines into an intro and ingredient groups (heading,
  ingredient lines, instructions), with diagnostics for posts it cannot read as a recipe.
- `extract/inventory` builds content-free statistics over a WXR document: counts, public slugs
  and public permalinks only.
- `gram/annotate` marks durations, temperatures and ingredient mentions in the instruction text.
- `gram/generate` produces the deterministic draft of a post: the Gram source with its
  frontmatter, the editorial article in Markdown, and the `ConversionReview` that declares every
  rewrite, interpretation and line moved to the article. Source text is written literally: the
  article escapes Markdown and HTML syntax, and lines holding Gram-reserved characters or links
  move to the article.

## Faithfulness check

`checkFaithfulness` (`src/check/faithfulness.ts`) compares a draft with its source post. A
recipe the official toolchain accepts is not necessarily faithful: the toolchain status and the
faithfulness errors are reported apart. Every difference the review does not declare is an
error, under one of 21 codes, checked in this order:

- **toolchain**: `gram-parse-error`, `gram-not-formatted`, `gram-warning` (unless the review
  accepts its code);
- **ingredients**: each list line is paired with a usage of its quantity (`ingredient-missing`,
  `ingredient-mismatch`, `note-not-in-source`, `ingredient-added`, `alias-unrelated`,
  `quantity-contradicts-text`), and each ingredient group stays in a section of its own with its
  own steps (`group-split`, `groups-merged`, `group-without-steps`);
- **timers**: a duration pointing back to one already timed is not timed again
  (`timer-back-reference`), and a duration per unit of mass or length is a rate, never timed,
  so it never counts in the total time (`timer-rate`);
- **lines**: every intro line, heading and instruction is found, in order, in the Gram text
  after the declared rewrites, in the article, in the frontmatter, or is declared interpreted or
  dropped (`line-missing`, `step-interpreted`, `step-moved-undeclared` for an instruction moved
  to the article without a declaration); Gram text no source line accounts for must be a
  declared addition (`text-added`);
- **yield**: a heading stating a yield leaves `portions` or `makes` in the frontmatter
  (`yield-missing`);
- **images and links**: every image is in the article, under its URL or its resolved file
  (`image-missing`), and every http(s) link target survives or is declared dropped
  (`link-missing`).

The report also lists where each source line was found, the images, and how many times each
rewrite applied.

The check reads Gram's compiled model from `@gram-lang/kitchen` 1.6.2. Its published types do
not cover every field the check needs (quantity shapes, preparation notes, modifiers, aliases,
timers), so those reads go through casts gathered in `src/check/compiled.ts`: a Gram upgrade is
checked in that one file.

## Privacy

`parseWxr` returns the raw document (`WxrDocument`): unfiltered, it keeps author logins and
e-mails, commenter e-mails, URLs and IP addresses, comment bodies and meta, and every postmeta
key. It lives in memory only. Anything written to an output goes through
`toPublishable(doc, options?)` (`src/wxr/privacy.ts`), which returns a separate type,
`PublishableDocument`, built field by field so that a field added to the raw types later never
reaches it by accident.

- **Authors**: the login and e-mail are dropped; the display name is kept as the public byline.
  Items carry `creatorDisplayName` (`null` when the export lists no such author) instead of the
  creator's login.
- **Comments**: no body and no commenter identity. Each comment keeps its id, a pseudonym, its
  GMT date, its parent comment id and its approval status. Publishing filtered comment bodies is
  a roadmap item.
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

The acceptance test (`test/acceptance/real-export.test.ts`) checks the publishable view of a real
export, item bodies and excerpts left aside: no e-mail-like string, no IPv4 or IPv6 address, no
raw e-mail or IP of the export, and well-formed pseudonyms that match no commenter name.

## Layout

```text
src/
  wxr/        parse, entities, media, types, privacy
  html/       lines
  language/   types (the LanguagePack port), fr/ (index, ingredient-line, grammar, vocabulary)
  text/       typography, edit-distance
  site/       conventions (the SiteConventions port)
  extract/    segment, inventory
  gram/       toolchain, step-text, annotate, generate
  check/      faithfulness, compiled (reads of Gram's compiled model)
  review/     review
  media/      plan, with host and output layout as parameters
  paths.ts    safe slugs
  cli/        planned: inventory, then the conversion commands
```

## Provenance of the code

The first modules are ported from `carnet-de-saveurs/migration`, an earlier migration tool written
for a single blog. Only its generic parts are ported, with synthetic tests; its blog-specific
content, fixtures and URLs stay out of this repository. M2 ported its segmentation, inventory,
annotation, generation and faithfulness check, with the French specifics moved into the `fr`
language pack and the blog's choices into the site conventions.
