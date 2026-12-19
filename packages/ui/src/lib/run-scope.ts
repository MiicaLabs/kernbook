/** Which cells a Run all variant runs: all, the ones above the focused cell, or the focused cell and those below. */
export type RunScope = "all" | "above" | "fromHere";

/** The cells of `scope` in notebook order; with no focused cell, "above" runs nothing and "fromHere" runs all. */
export function cellsToRun<T extends { id: string }>(cells: T[], focusedId: string, scope: RunScope): T[] {
  const at = cells.findIndex((c) => c.id === focusedId);
  if (scope === "above") return at < 0 ? [] : cells.slice(0, at);
  if (scope === "fromHere") return at < 0 ? cells : cells.slice(at);
  return cells;
}
