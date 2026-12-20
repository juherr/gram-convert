---
"@gram-convert/export-schema-org": minor
---

Tell the two date refusals a well-formed date-time can meet from a value that is no date: a
frontmatter `published` or `updated` without `Z` nor an offset is now reported as
`noTimeZone`, and one with an offset outside `-12:00` to `+14:00` as `offsetOutOfRange`, both
formerly `notIsoDate` (astro-gram#220). The new `dateRefusal()` gives that reason for any value.
The `SchemaOrgOptions` types accept `undefined`, which counts as an option left out, and the
`SchemaOrgInput` documentation says a hand-built model must hold every field Gram's compiler
writes.
