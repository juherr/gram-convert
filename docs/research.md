# Research report — M0

Adapted from astro-gram's research report. Claims carried over from it were checked against
`@gram-lang/*` 1.6.2 on 2026-12-05; the source is named next to each one.

## 1. Upstream Gram ecosystem

### Sources and packages

- Source repository: <https://git.gram-lang.org/gram-lang/gram> (a Bun/Turbo monorepo; also
  hosts the documentation site under `packages/docs`).
- License: **GPL-3.0-or-later** for every published package (`npm view @gram-lang/<pkg> license`,
  `LICENSE` at the repository root).
- Published packages, all versioned together (1.6.2, published 2026-12-04), and their use here:

| Package | Role | Used by gram-convert |
|---|---|---|
| `@gram-lang/parser` | Source → AST (`getAST`) | **yes**: parses every generated recipe |
| `@gram-lang/kitchen` | AST → compiled model (`compile`), scaling, warnings | **yes**: compiled model for validation and the faithfulness check |
| `@gram-lang/format` | Canonical formatter | **yes**: generated recipes are written in canonical form |
| `@gram-lang/cli` | `gram` CLI, `runPipeline()` | dev only: the official validation of the corpus |
| `@gram-lang/modules` | `@use` resolution and composition | not yet; only if generated recipes split preparations into modules |
| `@gram-lang/scheduler` | Timeline, calendar projection, run sheet | no, unless a need is shown |
| `@gram-lang/analyzer` | Mass, yield, nutrition (needs an ingredient database) | no, unless a need is shown |
| `@gram-lang/renderer` | HTML / Markdown / text views | no: rendering belongs to consumers (astro-gram) |
| `@gram-lang/i18n` | Units and UI strings | indirectly |

`@gram-lang/cli` is a development dependency only: it pulls AI SDKs, Ink and React (astro-gram's
report measured 406 KB plus those), which the converter does not need at runtime.

### Facts the converter relies on

Carried over from astro-gram's report (checked against 1.6.2 on 2026-12-05):

- **Parse errors do not throw from `compile`.** Inside the module pipeline, a syntax error comes
  back as a `MODULE_PARSE_ERROR` warning and `compile` still returns a result with no title and no
  sections (probe). Errors are recognised with `warningSeverityOf(code) === 'error'`.
- **Compiled model.** `CompilationResult` holds `title`, `slug`, `meta` (all frontmatter keys,
  values as strings or string arrays), `registry`, `shopping_list`, `cookware`,
  `sections[].steps[].content` (typed tokens), `warnings`, `metrics`, `schedule` and more. It is
  plain JSON. Consumers are asked to ignore unknown properties
  ([build-custom-ui](https://gram-lang.org/docs/how-to/build-custom-ui/)).
- **Frontmatter is not YAML.** Gram reads flat `key: value` lines only; a comment or an indented
  line makes the whole block unreadable, silently
  ([document-structure](https://gram-lang.org/docs/reference/syntax/document-structure/)).
  Native functional keys: `portions`, `densities`, `language` (since 1.6.0). Informational keys
  include `title`, `description`, `author`, `tags`, `category`, `source`, `makes`. Any other key
  is preserved as custom metadata. `servings` / `yield` / `yields` are deprecated since 1.6.0.
  This informed the provenance metadata decision in [#11](https://github.com/juherr/gram-convert/issues/11).
- **Modules.** `@use "./x.gram" as &name` imports a section output (`## Title ->&name`);
  specifiers are confined to a project root. A candidate for multi-preparation recipes.
- **Runtime.** All packages are ESM-only, run in Node and browsers, and have no native
  dependencies.

## 2. Licensing assessment

Not legal advice; a decision for the maintainer.

- gram-convert imports GPL-3.0-or-later modules (`parser`, `kitchen`, `format`) at run time.
  Under the FSF's reading, a program that links (here: imports) GPL code forms a combined work, so
  the tool, once distributed, must be under a GPL-compatible license, in practice
  **GPL-3.0-or-later** (or AGPL-3.0).
- The corpus it produces (`.gram` files, Markdown, JSON reports) is program output derived from
  the blog's own content, and is generally not covered by the GPL. Unlike astro-gram, the
  converter copies no Gram stylesheet or markup template into its output.
- Decided on 2026-12-20 (ADR-0002): every package is GPL-3.0-or-later, with no Section 7
  exception; the packages stay `private` until their first publication (#112).
