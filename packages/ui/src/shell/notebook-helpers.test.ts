import { describe, expect, it } from "vitest";
import type { NotebookDocument } from "../ports";
import { basename, docLanguages, markdownHeadings, newCell, outlineItems } from "./notebook-helpers";

const doc = (cells: NotebookDocument["cells"]): NotebookDocument =>
  ({ path: "/w/a.md", default_kernel: "rust", crates: [], dependencies: [], cells }) as NotebookDocument;
const code = (id: string, language: string) => ({ kind: "code" as const, id, language, source: "", execution_count: null });
const note = (id: string, source: string) => ({ kind: "markdown" as const, id, source });

describe("notebook helpers", () => {
  it("takes the last path segment, ignoring a trailing slash", () => {
    expect(basename("/Users/demo/notebooks/")).toBe("notebooks");
    expect(basename("")).toBe("");
  });

  it("reads #, ## and ### headings only, without trailing hashes", () => {
    expect(markdownHeadings("# Title ##\ntext\n## Part\n#### deep\n###   Small")).toEqual([
      { label: "Title", level: 1 },
      { label: "Part", level: 2 },
      { label: "Small", level: 3 },
    ]);
  });

  it("lists each code language once, in order of first use", () => {
    expect(docLanguages(doc([code("a", "rust"), note("n", "x"), code("b", "python"), code("c", "rust")]))).toEqual([
      "rust",
      "python",
    ]);
    expect(docLanguages(null)).toEqual([]);
  });

  it("numbers code cells without counting notes, and gives note headings stable ids", () => {
    const items = outlineItems(doc([note("n", "# Intro\n## More"), code("a", "rust"), code("b", "go")]), (n, l) => `${n}:${l}`);
    expect(items).toEqual([
      { id: "n:0", label: "Intro", level: 1 },
      { id: "n:1", label: "More", level: 2 },
      { id: "a", label: "1:RUST" },
      { id: "b", label: "2:GO" },
    ]);
  });

  it("creates an empty cell of the asked kind with a fresh id", () => {
    const a = newCell("markdown");
    const b = newCell("python");
    expect(a).toMatchObject({ kind: "markdown", source: "" });
    expect(b).toMatchObject({ kind: "code", language: "python", execution_count: null });
    expect(a.id).not.toBe(b.id);
  });
});
