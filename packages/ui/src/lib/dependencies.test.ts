import { describe, expect, it } from "vitest";
import type { Dependency, NotebookDocument } from "../ports";
import {
  dependencyKey,
  ecosystemOf,
  hasPackageCells,
  parseSpec,
  specText,
  notebookDependencies,
  removeDependency,
  statusOf,
  upsertDependency,
  versionLabel,
  withDependencies,
} from "./dependencies";

const dep = (language: Dependency["language"], name: string, version = "1"): Dependency => ({ language, name, version });
const doc = (over: Partial<NotebookDocument> = {}): NotebookDocument => ({
  path: "/w/a.md",
  default_kernel: "rust",
  crates: [],
  cells: [],
  ...over,
});

describe("dependencies", () => {
  it("groups JavaScript and TypeScript into one ecosystem", () => {
    expect(ecosystemOf("js")).toBe("js");
    expect(ecosystemOf("ts")).toBe("js");
    expect(ecosystemOf("go")).toBe("go");
    expect(ecosystemOf("rust")).toBe("rust");
  });

  it("keys a Go module by its module path and everything else by name", () => {
    expect(dependencyKey({ ...dep("go", ""), module: "github.com/google/uuid" })).toBe("go:github.com/google/uuid");
    expect(dependencyKey(dep("python", "requests"))).toBe("python:requests");
    expect(dependencyKey(dep("ts", "zod"))).not.toBe(dependencyKey(dep("js", "zod")));
  });

  it("reads legacy crates as Rust dependencies", () => {
    const read = notebookDependencies(doc({ crates: [{ name: "serde", version: "1", features: ["derive"] }] }));
    expect(read).toEqual([{ language: "rust", name: "serde", version: "1", features: ["derive"], defaultFeatures: true }]);
    expect(notebookDependencies(doc({ dependencies: [dep("python", "rich")] }))).toEqual([dep("python", "rich")]);
  });

  it("keeps the legacy crates equal to the Rust entries", () => {
    const next = withDependencies(doc(), [
      { ...dep("rust", "serde"), features: ["derive"] },
      dep("python", "requests"),
    ]);
    expect(next.crates).toEqual([{ name: "serde", version: "1", features: ["derive"] }]);
    expect(next.dependencies).toHaveLength(2);
  });

  it("adds, replaces in place and removes", () => {
    const list = [dep("python", "a"), dep("python", "b"), dep("go", "m")];
    expect(upsertDependency(list, dep("python", "c")).map((d) => d.name)).toEqual(["a", "b", "m", "c"]);
    expect(upsertDependency(list, dep("python", "b", "2")).map((d) => d.version)).toEqual(["1", "1", "2"]);
    const renamed = upsertDependency(list, dep("python", "z"), dep("python", "a"));
    expect(renamed.map((d) => d.name)).toEqual(["z", "b", "m"]);
    expect(removeDependency(list, dep("python", "b")).map((d) => d.name)).toEqual(["a", "m"]);
  });

  it("says latest for an empty version", () => {
    expect(versionLabel(dep("js", "zod", ""))).toBe("latest");
    expect(versionLabel(dep("js", "zod", "^3"))).toBe("^3");
  });

  it("falls back to idle for an ecosystem without a status", () => {
    expect(statusOf([], "go")).toEqual({ ecosystem: "go", state: "idle", log: [] });
    const error = { ecosystem: "js" as const, state: "error" as const, log: ["x"] };
    expect(statusOf([error], "js")).toBe(error);
  });

  it("offers packages for any code cell except SQL", () => {
    const code = (language: string) => ({ kind: "code" as const, id: "c", language, source: "", execution_count: null });
    expect(hasPackageCells(doc({ cells: [code("sql")] }))).toBe(false);
    expect(hasPackageCells(doc({ cells: [code("sql"), code("python")] }))).toBe(true);
    expect(hasPackageCells(doc())).toBe(false);
  });

  it("reads name@version, scoped npm names and Python requirements from the quick-add field", () => {
    expect(parseSpec("rust", " serde@1.0 ")).toEqual({ name: "serde", version: "1.0" });
    expect(parseSpec("rust", "serde")).toEqual({ name: "serde", version: "" });
    expect(parseSpec("ts", "@acme/ui")).toEqual({ name: "@acme/ui", version: "" });
    expect(parseSpec("ts", "@acme/ui@^1")).toEqual({ name: "@acme/ui", version: "^1" });
    expect(parseSpec("go", "github.com/google/uuid@v1.6.0")).toEqual({ name: "github.com/google/uuid", version: "v1.6.0" });
    expect(parseSpec("python", "requests>=2,<3")).toEqual({ name: "requests", version: ">=2,<3" });
    expect(parseSpec("rust", "a>=1")).toEqual({ name: "a>=1", version: "" });
  });

  it("writes a dependency back as the text that reads into it", () => {
    for (const d of [dep("rust", "serde", "1"), dep("ts", "@acme/ui", "^1"), dep("python", "requests", ">=2"), dep("js", "zod", "")]) {
      expect(parseSpec(d.language, specText(d))).toEqual({ name: d.name, version: d.version });
    }
    expect(specText(dep("rust", "serde", "*"))).toBe("serde");
  });
});
