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

  it("folds a real EvCxR panic down to the cell's own frame", () => {
    const RUSTLIB = "./Users/dev/.rustup/toolchains/stable-aarch64-apple-darwin/lib/rustlib/src/rust/library";
    const TMP = "./private/var/folders/vf/xx/T/.tmpulbI14/src/lib.rs";
    const real = [
      "thread '<unnamed>' (918525) panicked at src/lib.rs:112:2:",
      "index out of bounds: the len is 0 but the index is 3",
      "stack backtrace:",
      "   0: __rustc::rust_begin_unwind",
      "   1: core::panicking::panic_fmt",
      "   2: core::panicking::panic_bounds_check",
      "   3: index<i32>",
      `             at ${RUSTLIB}/core/src/slice/index.rs:238:10`,
      "   4: index<i32, usize>",
      `             at ${RUSTLIB}/core/src/slice/index.rs:19:15`,
      "   5: index<i32, usize, alloc::alloc::Global>",
      `             at ${RUSTLIB}/alloc/src/vec/mod.rs:3896:9`,
      "   6: {closure#0}",
      `             at ${TMP}:112:2`,
      "   7: ___rust_try",
      "   8: catch_unwind<(), core::panic::unwind_safe::AssertUnwindSafe<ctx::run_user_code_2::{closure_env#0}>>",
      `             at ${RUSTLIB}/std/src/panicking.rs:541:19`,
      "   9: catch_unwind<core::panic::unwind_safe::AssertUnwindSafe<ctx::run_user_code_2::{closure_env#0}>, ()>",
      `             at ${RUSTLIB}/std/src/panic.rs:359:14`,
      "  10: run_user_code_2",
      `             at ${TMP}:93:7`,
      "  11: <evcxr::runtime::Runtime>::run_loop",
      "  12: evcxr::runtime::runtime_hook",
      "  13: evcxr_jupyter::main",
      "note: Some details are omitted, run with `RUST_BACKTRACE=full` for a verbose backtrace.",
    ].join("\n");
    const result = foldBacktrace(real);
    expect(result?.hiddenFrames).toBe(13);
    expect(result?.folded).toBe(
      [
        "thread '<unnamed>' (918525) panicked at src/lib.rs:112:2:",
        "index out of bounds: the len is 0 but the index is 3",
        "stack backtrace:",
        "   6: {closure#0}",
        `             at ${TMP}:112:2`,
        "note: Some details are omitted, run with `RUST_BACKTRACE=full` for a verbose backtrace.",
      ].join("\n"),
    );
  });

  it("does not take a dependency's src/lib.rs for the cell", () => {
    const dep = "stack backtrace:\n   0: serde::de::fail\n             at ./Users/dev/.cargo/registry/src/x/serde-1.0/src/lib.rs:10:1";
    expect(foldBacktrace(dep)).toBeNull();
  });
});
