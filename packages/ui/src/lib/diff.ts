/** A line-by-line diff with word-level highlights inside changed lines. Pure: no DOM, no host call. */

export type DiffKind = "same" | "add" | "del";

export interface Segment {
  text: string;
  /** The words of a changed line that differ from the paired line on the other side. */
  changed: boolean;
}

export interface DiffRow {
  kind: DiffKind;
  /** 1-based line number in the old text; absent on an added line. */
  oldNo?: number;
  /** 1-based line number in the new text; absent on a removed line. */
  newNo?: number;
  text: string;
  /** Present on a changed line that has a counterpart, so only the differing words are marked. */
  segments?: Segment[];
}

/** Largest table the line comparison fills: past it the middle of the texts shows as removed then added. */
const MAX_CELLS = 4_000_000;

/** Pairs of equal items of `a` and `b`, in order: the longest common subsequence. */
function lcs<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): [number, number][] | null {
  if ((a.length + 1) * (b.length + 1) > MAX_CELLS) return null;
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = same(a[i], b[j])
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(a[i], b[j])) {
      pairs.push([i++, j++]);
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

const lines = (text: string): string[] => (text === "" ? [] : text.replace(/\r\n/g, "\n").split("\n"));

/** Words, runs of spaces and single symbols, so a changed word is marked without its neighbours. */
const tokens = (line: string): string[] => line.match(/\s+|\w+|[^\w\s]/gu) ?? [];

/** How the two versions of a changed line split into unchanged and changed pieces. */
export function wordSegments(oldLine: string, newLine: string): { old: Segment[]; new: Segment[] } {
  const a = tokens(oldLine);
  const b = tokens(newLine);
  const pairs = lcs(a, b, (x, y) => x === y) ?? [];
  const keptA = new Set(pairs.map(([i]) => i));
  const keptB = new Set(pairs.map(([, j]) => j));
  const build = (list: string[], kept: Set<number>): Segment[] => {
    const out: Segment[] = [];
    list.forEach((text, index) => {
      const changed = !kept.has(index);
      const last = out[out.length - 1];
      if (last && last.changed === changed) last.text += text;
      else out.push({ text, changed });
    });
    return out;
  };
  return { old: build(a, keptA), new: build(b, keptB) };
}

/** Rows that end up next to each other in a block of removed then added lines get their words marked. */
function markWords(rows: DiffRow[]): void {
  let i = 0;
  while (i < rows.length) {
    if (rows[i].kind === "same") {
      i++;
      continue;
    }
    let end = i;
    while (end < rows.length && rows[end].kind !== "same") end++;
    const removed = rows.slice(i, end).filter((r) => r.kind === "del");
    const added = rows.slice(i, end).filter((r) => r.kind === "add");
    for (let k = 0; k < Math.min(removed.length, added.length); k++) {
      const { old, new: next } = wordSegments(removed[k].text, added[k].text);
      // Two lines with nothing in common are simply replaced: marking every word would be noise.
      if (old.some((s) => !s.changed) || next.some((s) => !s.changed)) {
        removed[k].segments = old;
        added[k].segments = next;
      }
    }
    i = end;
  }
}

export function diffLines(oldText: string, newText: string): DiffRow[] {
  const a = lines(oldText);
  const b = lines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const pairs = lcs(midA, midB, (x, y) => x === y) ?? [];

  const rows: DiffRow[] = [];
  const same = (index: number): DiffRow => ({ kind: "same", oldNo: index + 1, newNo: index + 1, text: a[index] });
  for (let i = 0; i < start; i++) rows.push(same(i));
  let i = 0;
  let j = 0;
  const flush = (toI: number, toJ: number) => {
    for (; i < toI; i++) rows.push({ kind: "del", oldNo: start + i + 1, text: midA[i] });
    for (; j < toJ; j++) rows.push({ kind: "add", newNo: start + j + 1, text: midB[j] });
  };
  for (const [pi, pj] of pairs) {
    flush(pi, pj);
    rows.push({ kind: "same", oldNo: start + i + 1, newNo: start + j + 1, text: midA[i] });
    i++;
    j++;
  }
  flush(midA.length, midB.length);
  for (let k = endA; k < a.length; k++) {
    rows.push({ kind: "same", oldNo: k + 1, newNo: endB + (k - endA) + 1, text: a[k] });
  }
  markWords(rows);
  return rows;
}

export interface SideRow {
  left?: DiffRow;
  right?: DiffRow;
}

/** The unified rows laid out in two columns: a removed line faces the added line that replaces it. */
export function sideBySide(rows: DiffRow[]): SideRow[] {
  const out: SideRow[] = [];
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    if (row.kind === "same") {
      out.push({ left: row, right: row });
      i++;
      continue;
    }
    const removed: DiffRow[] = [];
    const added: DiffRow[] = [];
    while (i < rows.length && rows[i].kind !== "same") {
      (rows[i].kind === "del" ? removed : added).push(rows[i]);
      i++;
    }
    for (let k = 0; k < Math.max(removed.length, added.length); k++) {
      out.push({ left: removed[k], right: added[k] });
    }
  }
  return out;
}

export interface DiffStats {
  added: number;
  removed: number;
}

export const diffStats = (rows: DiffRow[]): DiffStats => ({
  added: rows.filter((r) => r.kind === "add").length,
  removed: rows.filter((r) => r.kind === "del").length,
});

/** Lines of context kept around each change when the unchanged stretches are folded. */
export const CONTEXT_LINES = 3;

export type Folded = { type: "row"; row: DiffRow } | { type: "fold"; hidden: number; rows: DiffRow[] };

/** Hides long unchanged stretches, keeping `context` lines next to every change. */
export function foldUnchanged(rows: DiffRow[], context = CONTEXT_LINES): Folded[] {
  const keep = rows.map(() => false);
  rows.forEach((row, i) => {
    if (row.kind === "same") return;
    for (let k = Math.max(0, i - context); k <= Math.min(rows.length - 1, i + context); k++) keep[k] = true;
  });
  const out: Folded[] = [];
  let hidden: DiffRow[] = [];
  const closeFold = () => {
    if (hidden.length > 0) out.push({ type: "fold", hidden: hidden.length, rows: hidden });
    hidden = [];
  };
  rows.forEach((row, i) => {
    if (keep[i]) {
      closeFold();
      out.push({ type: "row", row });
    } else {
      hidden.push(row);
    }
  });
  closeFold();
  return out;
}
