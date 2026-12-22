import { describe, expect, it } from "vitest";
import type { WorkspaceTreeNode } from "../../../ports";
import { childrenOf, dirname, finalName, flatten, folderRows, inside } from "./tree-helpers";

const file = (path: string): WorkspaceTreeNode => ({ kind: "file", name: path.split("/").pop()!, path, file_kind: "md" });
const dir = (path: string, children: WorkspaceTreeNode[] = []): WorkspaceTreeNode => ({
  kind: "dir",
  name: path.split("/").pop()!,
  path,
  children,
});

const tree = [dir("/w/a", [dir("/w/a/b", [file("/w/a/b/deep.md")]), file("/w/a/one.md")]), file("/w/top.md")];

describe("tree helpers", () => {
  it("dirname and inside work on path segments, not prefixes", () => {
    expect(dirname("/w/a/one.md")).toBe("/w/a");
    expect(dirname("/top")).toBe("/");
    expect(inside("/w/a/b", "/w/a")).toBe(true);
    expect(inside("/w/a", "/w/a")).toBe(true);
    expect(inside("/w/ab", "/w/a")).toBe(false);
  });

  it("finalName adds .md to a new notebook and keeps a renamed file's extension", () => {
    expect(finalName(" notes ", "notebook")).toBe("notes.md");
    expect(finalName("notes.md", "notebook")).toBe("notes.md");
    expect(finalName("docs", "folder")).toBe("docs");
    expect(finalName("renamed", "notebook", file("/w/old.ipynb"))).toBe("renamed.ipynb");
    expect(finalName("renamed.md", "notebook", file("/w/old.ipynb"))).toBe("renamed.md");
    expect(finalName("v1.2", "folder", dir("/w/old"))).toBe("v1.2");
  });

  it("childrenOf finds a nested folder's entries, the root's, and nothing for an unknown folder", () => {
    expect(childrenOf(tree, "/w", "/w")).toBe(tree);
    expect(childrenOf(tree, "/w/a/b", "/w").map((n) => n.path)).toEqual(["/w/a/b/deep.md"]);
    expect(childrenOf(tree, "/w/zzz", "/w")).toEqual([]);
  });

  it("flatten shows children only under open folders, with depth and parent", () => {
    expect(flatten(tree, new Set(), "/w").map((r) => r.node.path)).toEqual(["/w/a", "/w/top.md"]);
    const rows = flatten(tree, new Set(["/w/a", "/w/a/b"]), "/w");
    expect(rows.map((r) => [r.node.path, r.depth, r.parent])).toEqual([
      ["/w/a", 0, "/w"],
      ["/w/a/b", 1, "/w/a"],
      ["/w/a/b/deep.md", 2, "/w/a/b"],
      ["/w/a/one.md", 1, "/w/a"],
      ["/w/top.md", 0, "/w"],
    ]);
  });

  it("folderRows lists every folder in tree order from depth 1", () => {
    expect(folderRows(tree)).toEqual([
      { name: "a", path: "/w/a", depth: 1 },
      { name: "b", path: "/w/a/b", depth: 2 },
    ]);
  });
});
