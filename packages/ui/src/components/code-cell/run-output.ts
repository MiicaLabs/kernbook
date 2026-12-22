// Kernels color their output with ANSI escape codes, which the panel shows as plain text.
const ANSI = new RegExp("\\u001b\\[[0-9;?]*[ -/]*[@-~]", "g");
export const stripAnsi = (text: string) => text.replace(ANSI, "");

// A cell that prints without end keeps only its latest lines, so the panel and each update stay bounded.
export const OUTPUT_LINE_LIMIT = 50_000;

/** A kernel interrupt: Rust and Python raise KeyboardInterrupt, Go reports `signal: interrupt` as ERROR. */
export const isInterrupt = (ename: string, evalue: string) =>
  ename === "KeyboardInterrupt" || (ename === "ERROR" && evalue.startsWith("signal: interrupt"));
