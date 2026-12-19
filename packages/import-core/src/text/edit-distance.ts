/**
 * Whether two words differ by at most one letter (substituted, added or dropped): the
 * tolerance used for an alias of an ingredient name, and for a typo between a listed name
 * and its mention in a step.
 */
export function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < short.length && long[i] === short[i]) i++;
  return long.slice(i + 1) === short.slice(long.length === short.length ? i + 1 : i);
}
