import { describe, expect, it } from "vitest";
import { foldBacktrace } from "./backtrace";

const PANIC = [
  "thread '<unnamed>' (7) panicked at src/lib.rs:114:2:",
  "index out of bounds: the len is 0 but the index is 3",
  "stack backtrace:",
  "   0: __rustc::rust_begin_unwind",
  "   1: core::panicking::panic_fmt",
  "   2: ctx::run_user_code_2::{closure#0}",
  "             at ./src/lib.rs:114:2",
  "   3: <evcxr::runtime::Runtime>::run_loop",
  "             at /evcxr/runtime.rs:9",
  "   4: evcxr_jupyter::main",
  "note: Some details are omitted.",
].join("\n");

describe("foldBacktrace", () => {
  it("keeps the panic message, the cell's own frame and the trailing note", () => {
    const result = foldBacktrace(PANIC);
    expect(result?.hiddenFrames).toBe(4);
    expect(result?.folded).toBe(
      [
        "thread '<unnamed>' (7) panicked at src/lib.rs:114:2:",
        "index out of bounds: the len is 0 but the index is 3",
        "stack backtrace:",
        "   2: ctx::run_user_code_2::{closure#0}",
        "             at ./src/lib.rs:114:2",
        "note: Some details are omitted.",
      ].join("\n"),
    );
  });

  it("leaves text without a backtrace, or without a cell frame, unchanged", () => {
    expect(foldBacktrace("cannot find value `x` in this scope")).toBeNull();
    expect(foldBacktrace("stack backtrace:\n   0: core::panicking::panic_fmt")).toBeNull();
  });

  it("has nothing to fold when every frame is the cell's", () => {
    expect(foldBacktrace("stack backtrace:\n   0: ctx::run_user_code_1")).toBeNull();
  });
});
