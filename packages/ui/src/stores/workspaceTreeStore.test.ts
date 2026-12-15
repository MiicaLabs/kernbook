// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { TREE_KEY, createWorkspaceTreeStore } from "./workspaceTreeStore";

beforeEach(() => localStorage.clear());

describe("workspaceTreeStore", () => {
  it("keeps open folders per workspace and persists them", () => {
    const store = createWorkspaceTreeStore();
    store.toggle("/a", "/a/x");
    store.toggle("/b", "/b/y");
    expect(store.expanded("/a")).toEqual(["/a/x"]);
    expect(createWorkspaceTreeStore().expanded("/b")).toEqual(["/b/y"]);
    store.toggle("/a", "/a/x");
    expect(createWorkspaceTreeStore().expanded("/a")).toEqual([]);
  });

  it("rebases open folders when a parent is renamed", () => {
    const store = createWorkspaceTreeStore();
    store.set("/a", "/a/x", true);
    store.set("/a", "/a/x/deep", true);
    store.rebase("/a", "/a/x", "/a/z");
    expect(store.expanded("/a")).toEqual(["/a/z", "/a/z/deep"]);
  });

  it("ignores corrupt saved data", () => {
    localStorage.setItem(TREE_KEY, "{nope");
    expect(createWorkspaceTreeStore().expanded("/a")).toEqual([]);
  });
});
