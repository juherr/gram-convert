import type { Compiled } from '../../core/toolchain.js';

type Section = Compiled['sections'][number];
type StepItem = Section['steps'][number];
type Token = Extract<StepItem, { type: 'step' }>['content'][number];

/**
 * Reading text of a compiled step: what a cook reads once markers are gone.
 * Ingredients show their alias when one is given, else their registry name.
 * The kitchen drops the space that follows a token, so callers must compare
 * texts with whitespace-insensitive equality.
 */
export function tokenText(token: Token, compiled: Compiled): string {
  if (typeof token === 'string') return token;
  if (!('type' in token) || token.type === undefined || token.type === 'reference') {
    const usage = token as { id: string; alias?: string | null; name?: string };
    if (usage.alias) return usage.alias;
    return (
      usage.name ??
      compiled.registry.ingredients[usage.id]?.name ??
      compiled.registry.cookware[usage.id]?.name ??
      usage.id
    );
  }
  switch (token.type) {
    case 'temperature': {
      const t = token as { text?: string; quantity?: { text?: string }; unit?: string };
      return t.text ?? `${t.quantity?.text ?? ''}${t.unit ?? ''}`;
    }
    case 'timer':
      return (token as { raw?: string }).raw ?? '';
    case 'checkpoint':
      return (token as { state: string }).state;
    case 'comment':
      return '';
    case 'declaration':
      return (token as { name: string }).name;
    default:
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
        if (typeof t !== 'string' && 'type' in t && t.type === 'comment') {
          items.push({ section: title, kind: 'comment', text: (t as { value: string }).value });
        }
      }
    }
  }
  return items;
}
