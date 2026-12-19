import type { StepToken } from '@gram-lang/kitchen';

import type { Compiled } from '@wordpress-to-gram/core';

/**
 * Reading text of a compiled step: what a cook reads once markers are gone.
 * Ingredients show their alias when one is given, else their registry name.
 * The kitchen drops the space that follows a token, so callers must compare
 * texts with whitespace-insensitive equality.
 */
export function tokenText(token: StepToken, compiled: Compiled): string {
  if (typeof token === 'string') return token;
  switch (token.type) {
    // An ingredient or a piece of cookware (no `type` in Gram 1.7), or a reference to an intermediate.
    case undefined:
    case 'reference':
      if (token.alias) return token.alias;
      return token.name ?? compiled.registry.ingredients[token.id]?.name ?? compiled.registry.cookware[token.id]?.name ?? token.id;
    case 'temperature':
      return token.text ?? `${token.quantity?.text ?? ''}${token.unit ?? ''}`;
    case 'timer':
      return token.raw ?? '';
    case 'checkpoint':
      return token.state;
    case 'declaration':
      return token.name;
    case 'comment':
    case 'alternative':
      return '';
  }
}

export interface ReadingItem {
  section: string | null;
  kind: 'step' | 'comment';
  text: string;
}

/** Every step and line comment of the recipe, in document order. */
export function readingOrder(compiled: Compiled): ReadingItem[] {
  const items: ReadingItem[] = [];
  for (const section of compiled.sections) {
    // Since Gram 1.7.0 the types say what the JSON did: an untitled section omits `title`.
    const title = section.title ?? null;
    for (const step of section.steps) {
      if (step.type === 'comment') {
        items.push({ section: title, kind: 'comment', text: step.value });
        continue;
      }
      items.push({
        section: title,
        kind: 'step',
        text: step.content.map((t) => tokenText(t, compiled)).join(' '),
      });
      for (const t of step.content) {
        if (typeof t !== 'string' && t.type === 'comment') {
          items.push({ section: title, kind: 'comment', text: t.value });
        }
      }
    }
  }
  return items;
}
