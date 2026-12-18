/**
 * The package boundaries of ADR-0001 (docs/adr/0001-modular-import-and-export-adapters.md),
 * checked by test/unit/boundaries.test.ts. The TypeScript parser of dependency-cruiser 18 does
 * not support TypeScript 7.0, so sources are read with swc.
 */
module.exports = {
  forbidden: [
    {
      name: 'core-is-independent',
      comment: 'core depends on the official Gram packages only.',
      severity: 'error',
      from: { path: '^src/core/' },
      to: { path: '^src/(import|wordpress)/' },
    },
    {
      name: 'import-core-is-source-neutral',
      comment: 'Source-neutral authoring knows no Line, no HTML and no WordPress.',
      severity: 'error',
      from: { path: '^src/import/core/' },
      to: { path: '^src/(import/text|import/html|wordpress)/' },
    },
    {
      name: 'text-engine-parses-no-source',
      comment: 'The Line[] engine (generator, check) receives lines; it never parses HTML nor reads WordPress.',
      severity: 'error',
      from: { path: '^src/import/text/' },
      to: { path: '^src/(import/html|wordpress)/' },
    },
    {
      name: 'html-adapter-knows-no-wordpress',
      severity: 'error',
      from: { path: '^src/import/html/' },
      to: { path: '^src/wordpress/' },
    },
    {
      name: 'no-source-parser-in-the-engine',
      comment: 'HTML and XML parsers belong to their adapters.',
      severity: 'error',
      from: { path: '^src/(core|import/core|import/text)/' },
      to: { dependencyTypes: ['npm', 'npm-dev', 'npm-optional', 'npm-peer', 'npm-no-pkg', 'npm-unknown'], path: '(^|/)node_modules/(parse5|entities|fast-xml-parser)/' },
    },
    {
      name: 'fs-only-in-the-cli',
      comment: 'Only the CLI touches the filesystem; the rest receives adapters.',
      severity: 'error',
      from: { path: '^src/', pathNot: '^src/wordpress/cli/' },
      to: { dependencyTypes: ['core'], path: '^(node:)?fs(/promises)?$' },
    },
    {
      name: 'no-dev-dependency-at-runtime',
      severity: 'error',
      from: { path: '^src/' },
      to: { dependencyTypes: ['npm-dev'] },
    },
    {
      name: 'no-unresolvable',
      severity: 'error',
      from: { path: '^src/' },
      to: { couldNotResolve: true },
    },
  ],
  options: {
    parser: 'swc',
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
  },
};
