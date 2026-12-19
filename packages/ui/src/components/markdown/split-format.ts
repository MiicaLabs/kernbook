/** A formatting action of the Split toolbar: wrap the selection, prefix its lines, or insert a block. */
export type FormatOp =
  | { kind: "wrap"; before: string; after: string; placeholder: string }
  | { kind: "line"; prefix: string }
  | { kind: "block"; text: string };

export type Edit = { text: string; start: number; end: number };

/** Applies `op` to `text` with the selection `[start, end)`; returns the new text and the new selection. */
export function applyFormat(text: string, start: number, end: number, op: FormatOp): Edit {
  if (op.kind === "wrap") {
    const inner = text.slice(start, end) || op.placeholder;
    const next = text.slice(0, start) + op.before + inner + op.after + text.slice(end);
    const from = start + op.before.length;
    return { text: next, start: from, end: from + inner.length };
  }
  if (op.kind === "line") {
    // Every line the selection touches gets the prefix.
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const lines = text.slice(lineStart, end).split("\n");
    const prefixed = lines.map((line) => op.prefix + line).join("\n");
    const next = text.slice(0, lineStart) + prefixed + text.slice(end);
    return { text: next, start: start + op.prefix.length, end: end + op.prefix.length * lines.length };
  }
  // A block starts on its own line, separated by a blank line from what is before it.
  const before = text.slice(0, start);
  const gap = before === "" ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const next = before + gap + op.text + text.slice(end);
  const caret = before.length + gap.length + op.text.length;
  return { text: next, start: caret, end: caret };
}
