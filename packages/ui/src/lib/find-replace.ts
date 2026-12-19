/** One occurrence of the search text: the cell it is in and its offset in the cell's source. */
export interface Match {
  cellId: string;
  index: number;
}

const fold = (text: string, caseSensitive: boolean) => (caseSensitive ? text : text.toLowerCase());

/** Every occurrence of `query` (plain text, not a pattern) in the cells, in notebook order; none for an empty query. */
export function findMatches(cells: { id: string; source: string }[], query: string, caseSensitive: boolean): Match[] {
  if (!query) return [];
  const needle = fold(query, caseSensitive);
  return cells.flatMap((cell) => {
    const hay = fold(cell.source, caseSensitive);
    const found: Match[] = [];
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) {
      found.push({ cellId: cell.id, index: at });
    }
    return found;
  });
}

/** `source` with the match at `index` (of `length` characters) replaced. */
export const replaceAt = (source: string, index: number, length: number, replacement: string) =>
  source.slice(0, index) + replacement + source.slice(index + length);

/** `source` with every occurrence of `query` replaced, left to right, never inside a replacement. */
export function replaceEvery(source: string, query: string, replacement: string, caseSensitive: boolean): string {
  if (!query) return source;
  const hay = fold(source, caseSensitive);
  const needle = fold(query, caseSensitive);
  let out = "";
  let from = 0;
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, from)) {
    out += source.slice(from, at) + replacement;
    from = at + query.length;
  }
  return out + source.slice(from);
}
