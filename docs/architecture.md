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
  - site conventions (hosts, base URL, output layout, URL mapping rules).

Nothing specific to one blog lives in the core: it comes in through the language pack and the
site conventions.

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

## Planned layout

```text
src/
  wxr/        parse, entities, media, types, privacy
  html/       lines
  gram/       toolchain, step-text
  review/     review
  media/      plan, with host and output layout as parameters
  paths.ts    safe slugs
  cli/        inventory, then the conversion commands
```

## Provenance of the code

The first modules are ported from `carnet-de-saveurs/migration`, an earlier migration tool written
for a single blog. Only its generic parts are ported, with synthetic tests; its blog-specific
content, fixtures and URLs stay out of this repository.
