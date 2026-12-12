import { describe, expect, it } from "vitest";
import { recentWorkspaces } from "./recent-workspaces";

const nb = (path: string, dir: string, at: number) => ({ path, name: path.split("/").pop() ?? "", dir, last_opened_at: at });

describe("recentWorkspaces", () => {
  it("groups notebooks by folder and keeps the latest first", () => {
    const out = recentWorkspaces([
      nb("/h/Downloads/a.md", "~/Downloads", 30),
      nb("/h/code/app/b.md", "~/code/app", 20),
      nb("/h/Downloads/c.md", "~/Downloads", 10),
    ]);
    expect(out.map((w) => [w.name, w.latestPath, w.paths.length])).toEqual([
      ["Downloads", "/h/Downloads/a.md", 2],
      ["app", "/h/code/app/b.md", 1],
    ]);
  });

  it("names the home folder after its path", () => {
    expect(recentWorkspaces([nb("/h/x.md", "~", 1)])[0].name).toBe("~");
  });

  it("returns nothing when there are no recents", () => {
    expect(recentWorkspaces([])).toEqual([]);
  });
});
