import { describe, expect, it } from "vitest";
import type { DoctorCheck, KernelDescriptor } from "../ports";
import { LANGUAGE_NAMES, languageStatuses } from "./language-status";

const check = (id: string, severity: DoctorCheck["severity"] = "ok"): DoctorCheck => ({
  id,
  title: id,
  detail: "",
  badge: "",
  severity,
});
const rustChecks = ["rustc", "rust-src", "xcode-clt", "evcxr"].map((id) => check(id));
const pythonKernel: KernelDescriptor = {
  name: "python3",
  display_name: "Python 3",
  language: "python",
  spec_dir: "",
};
const states = (input: Parameters<typeof languageStatuses>[0]) =>
  Object.fromEntries(languageStatuses(input).map((s) => [s.id, s.state]));
const base = { kernels: [pythonKernel], checks: rustChecks, checking: false, configuring: null };

describe("languageStatuses", () => {
  it("lists the four languages in a fixed order", () => {
    expect(languageStatuses(base).map((s) => s.id)).toEqual(["notes", "sql", "python", "rust"]);
  });

  it("marks everything ready when Python and the Rust toolchain are present", () => {
    expect(states(base)).toEqual({ notes: "ready", sql: "ready", python: "ready", rust: "ready" });
  });

  it("reports a language as missing without blocking the others", () => {
    expect(states({ ...base, kernels: [], checks: [check("rustc", "error")] })).toEqual({
      notes: "ready",
      sql: "ready",
      python: "missing",
      rust: "missing",
    });
  });

  it("shows checking until discovery and Doctor have answered", () => {
    expect(states({ ...base, kernels: null, checks: [], checking: true })).toMatchObject({
      python: "checking",
      rust: "checking",
    });
  });

  it("shows Rust as configuring while Auto-Configure runs", () => {
    expect(states({ ...base, checks: [check("rustc", "error")], configuring: "rust" }).rust).toBe("configuring");
  });

  it("leaves the other languages alone while one is configuring", () => {
    expect(states({ ...base, kernels: [], configuring: "rust" })).toMatchObject({
      python: "missing",
      rust: "configuring",
    });
    expect(states({ ...base, checks: [check("rustc", "error")], configuring: "python" }).rust).toBe("missing");
  });
});

describe("Deno and Go", () => {
  it("are named for Doctor but never listed as a language onboarding waits for", () => {
    expect(LANGUAGE_NAMES.typescript).toContain("TypeScript");
    expect(LANGUAGE_NAMES.go).toBe("Go");
    expect(languageStatuses(base).map((s) => s.id)).not.toContain("go");
  });
});
