# @gram-convert/export-schema-org

## 0.1.1

### Patch Changes

- Updated dependencies
  - @gram-convert/core@0.1.1

## 0.1.0

### Minor Changes

- db31264: Tell the two date refusals a well-formed date-time can meet from a value that is no date: a
  frontmatter `published` or `updated` without `Z` nor an offset is now reported as
  `noTimeZone`, and one with an offset outside `-12:00` to `+14:00` as `offsetOutOfRange`, both
  formerly `notIsoDate` (astro-gram#220). The new `dateRefusal()` gives that reason for any value.
  The `SchemaOrgOptions` types accept `undefined`, which counts as an option left out, and the
  `SchemaOrgInput` documentation says a hand-built model must hold every field Gram's compiler
  writes.
- b2b0b91: `@gram-convert/core` and `@gram-convert/export-schema-org` are published to npm, first as the
  `0.1.0-next.0` pre-release under the `next` dist-tag (#112). The other packages stay private.
- 84e88f2: First public contract of the `@gram-convert/*` packages: GPL-3.0-or-later, one shared 0.x
  version, Gram `^1.7.1` and caret ranges on the other runtime dependencies, Node 22.23.4 or later,
  and the `.` entry point as each package's only public API.

### Patch Changes

- Updated dependencies [b2b0b91]
- Updated dependencies [84e88f2]
  - @gram-convert/core@0.1.0

## 0.1.0-next.0

### Minor Changes

- `@gram-convert/core` and `@gram-convert/export-schema-org` are published to npm, first as the
  `0.1.0-next.0` pre-release under the `next` dist-tag (#112). The other packages stay private.
- 84e88f2: First public contract of the `@gram-convert/*` packages: GPL-3.0-or-later, one shared 0.x
  version, Gram `^1.7.1` and caret ranges on the other runtime dependencies, Node 22.23.4 or later,
  and the `.` entry point as each package's only public API.

### Patch Changes

- Updated dependencies
- Updated dependencies [84e88f2]
  - @gram-convert/core@0.1.0-next.0
