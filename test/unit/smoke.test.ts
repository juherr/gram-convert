import { compile } from '@gram-lang/kitchen';
import { getAST } from '@gram-lang/parser';
import { describe, expect, it } from 'vitest';

import { PACKAGE_NAME } from '../../src/index.js';

describe('toolchain smoke test', () => {
  it('exposes the package name', () => {
    expect(PACKAGE_NAME).toBe('wordpress-to-gram');
  });

  it('compiles a Gram recipe with the official packages', () => {
    const source = "---\ntitle: 'Toast'\n---\n[Toast] @bread{2} with @butter{10g}.\n";

    const compiled = compile(getAST(source));

    expect(compiled.title).toBe('Toast');
    expect(compiled.warnings).toEqual([]);
    expect(compiled.sections.flatMap((section) => section.steps)).toHaveLength(1);
  });
});
