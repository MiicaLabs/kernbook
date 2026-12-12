const FRAME = /^\s*\d+:\s+(.*)$/;

/** A notebook cell compiles into the `ctx` crate, so its frames start with `ctx::`; every other frame is EvCxR, std or core. */
const isCellFrame = (symbol: string) => symbol.startsWith("ctx::");

/**
 * Splits a Rust panic backtrace into the text worth reading first and the number of frames left out.
 * Frames that are not the cell's own (panic machinery, EvCxR runtime) are dropped, along with their `at file:line` lines.
 * Returns null when the text has no backtrace, no cell frame, or nothing to fold, so the caller shows it unchanged.
 */
export function foldBacktrace(detail: string): { folded: string; hiddenFrames: number } | null {
  const kept: string[] = [];
  let hiddenFrames = 0;
  let cellFrames = 0;
  // Whether the `at file:line` lines being read belong to a frame that is kept.
  let inKeptFrame = true;
  for (const line of detail.split("\n")) {
    const frame = FRAME.exec(line);
    if (frame) {
      inKeptFrame = isCellFrame(frame[1]);
      if (inKeptFrame) cellFrames += 1;
      else hiddenFrames += 1;
    } else if (!inKeptFrame && /^\s+at\s/.test(line)) {
      continue;
    } else {
      inKeptFrame = true;
    }
    if (inKeptFrame) kept.push(line);
  }
  return cellFrames > 0 && hiddenFrames > 0 ? { folded: kept.join("\n"), hiddenFrames } : null;
}
