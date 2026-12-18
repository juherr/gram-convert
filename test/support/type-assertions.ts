import { parseSync } from '@swc/core';

/**
 * Every type assertion of a TypeScript source, found in its syntax tree (swc): `x as T` (`any`,
 * `never` and `unknown` included), `<T>x` and the non-null `x!`. `as const` and `satisfies`
 * assert nothing and are allowed; comments and strings are never read as code.
 */
export function typeAssertions(source: string): string[] {
  const found: string[] = [];
  // swc's spans count from a counter shared by every parse: a leading `;` anchors this one.
  // Spans count UTF-8 bytes.
  const code = Buffer.from(`;${source}`);
  const module = parseSync(code.toString(), { syntax: 'typescript' });
  const base = module.span.start;
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== 'object' || node === null) return;
    const { type, span } = node as { type?: unknown; span?: { start: number; end: number } };
    if ((type === 'TsAsExpression' || type === 'TsTypeAssertion' || type === 'TsNonNullExpression') && span) {
      found.push(code.subarray(span.start - base, span.end - base).toString());
    }
    Object.values(node).forEach(visit);
  };
  visit(module.body);
  return found;
}
