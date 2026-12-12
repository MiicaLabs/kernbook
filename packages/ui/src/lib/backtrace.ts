const FRAME = /^\s*\d+:\s+(.*)$/;
const LOCATION = /^\s+at\s+(.*)$/;
/** EvCxR's own wrapper around the cell, which is not the user's code even though it lives in the same file. */
const WRAPPER = /^run_user_code_\d+$/;

/**
 * A notebook cell is compiled into a temporary crate, so its frames either start with `ctx::` or point at that
 * crate's `src/lib.rs`. Dependencies (`.cargo`) have a `src/lib.rs` too, and std and core live under `rustlib`,
 * so those paths are excluded. EvCxR's `run_user_code_N` wrapper sits in the same file as the cell and is
 * excluded by name.
 */
function isCellFrame(symbol: string, locations: string[]) {
  if (symbol.startsWith("ctx::")) return true;
  if (WRAPPER.test(symbol)) return false;
  return locations.some(
    (at) => /src\/lib\.rs:\d+/.test(at) && !at.includes("/rustlib/") && !at.includes("/.cargo/"),
  );
}

/**
 * Splits a Rust panic backtrace into the text worth reading first and the number of frames left out.
 * A frame is its numbered line plus the `at file:line` lines under it. Frames that are not the cell's own
 * (panic machinery, EvCxR runtime) are dropped; every other line is kept.
 * Returns null when the text has no backtrace, no cell frame, or nothing to fold, so the caller shows it unchanged.
 */
export function foldBacktrace(detail: string): { folded: string; hiddenFrames: number } | null {
  const items: { lines: string[]; symbol?: string; locations: string[] }[] = [];
  for (const line of detail.split("\n")) {
    const frame = FRAME.exec(line);
    const location = LOCATION.exec(line);
    const last = items[items.length - 1];
    if (frame) items.push({ lines: [line], symbol: frame[1], locations: [] });
    else if (location && last?.symbol !== undefined) {
      last.lines.push(line);
      last.locations.push(location[1]);
    } else items.push({ lines: [line], locations: [] });
  }
  let cellFrames = 0;
  let hiddenFrames = 0;
  const kept = items.filter(({ symbol, locations }) => {
    if (symbol === undefined) return true;
    if (isCellFrame(symbol, locations)) {
      cellFrames += 1;
      return true;
    }
    hiddenFrames += 1;
    return false;
  });
  return cellFrames > 0 && hiddenFrames > 0
    ? { folded: kept.flatMap((item) => item.lines).join("\n"), hiddenFrames }
    : null;
}
