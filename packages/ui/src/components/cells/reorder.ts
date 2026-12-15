/** A copy of `items` with the entry at `from` moved to `to`; the entries themselves are untouched, so per-cell metadata such as `pin` travels with its cell. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return [...items];
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved as T);
  return next;
}
