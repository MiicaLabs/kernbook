import { describe, expect, it } from "vitest";
import type { DoctorCheck } from "../ports";
import { pendingFixSteps } from "./use-auto-configure";

const check = (id: string, fix_steps: string[], severity: DoctorCheck["severity"] = "error"): DoctorCheck => ({
  id,
  title: id,
  detail: "",
  badge: "",
  severity,
  fix_steps,
});

describe("pendingFixSteps", () => {
  it("lists each step of the failing checks once", () => {
    const checks = [
      check("rust-src", ["rust-src"], "warning"),
      check("evcxr", ["evcxr-install", "evcxr-register"]),
      check("again", ["rust-src"]),
      check("ok", ["xcode-clt"], "ok"),
    ];
    expect(pendingFixSteps(checks)).toEqual(["rust-src", "evcxr-install", "evcxr-register"]);
  });

  it("offers nothing for a Rust check the backend left without steps (rustc missing)", () => {
    expect(pendingFixSteps([check("rustc", []), check("rust-src", []), check("evcxr", [])])).toEqual([]);
  });

  it("keeps only the steps of the requested language", () => {
    const checks = [check("xcode-clt", ["xcode-clt"])];
    expect(pendingFixSteps(checks, "rust")).toEqual(["xcode-clt"]);
    expect(pendingFixSteps(checks, "python")).toEqual([]);
  });
});
