---
'@gram-convert/import-core': patch
'@gram-convert/import-jsonld': patch
---

Google Recipe metadata across a JSON-LD migration (#100):

- `import-jsonld` writes the source's `inLanguage` as Gram's `language` when it names the
  language pack's language, region included (`fr-FR`); the region was dropped silently before.
- An `author` whose type is not `Person` (an `Organization`) is reported as a loss
  (`type`, at its `@type` pointer): Gram's `author` holds names, which the exporter publishes as
  `Person`s.
- `import-core` exports `isLanguageTag`: the structure of a Unicode BCP 47 locale identifier, as
  `Intl.getCanonicalLocales` checks it (no registry lookup).
