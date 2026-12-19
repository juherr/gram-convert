import { compile } from '@gram-lang/kitchen';
import { getAST } from '@gram-lang/parser';
import { describe, expect, it } from 'vitest';

describe('toolchain smoke test', () => {
  it('compiles a Gram recipe with the official packages', () => {
    const source = "---\ntitle: 'Toast'\n---\n[Toast] @bread{2} with @butter{10g}.\n";

    const compiled = compile(getAST(source));

    expect(compiled.title).toBe('Toast');
    expect(compiled.warnings).toEqual([]);
    expect(compiled.sections.flatMap((section) => section.steps)).toHaveLength(1);
  });
});
