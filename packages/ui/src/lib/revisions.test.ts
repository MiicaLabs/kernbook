import { describe, expect, it } from "vitest";
import type { Revision } from "../ports";
import { defaultBase, describeChange, matchesSearch, parseChange, relativeTime, revisionLabel, revisionTree } from "./revisions";

const rev = (id: number, parentId: number | null, over: Partial<Revision> = {}): Revision => ({
  id,
  notebookPath: "/w/a.md",
  sha: `sha${id}`,
  title: null,
  change: "{}",
  source: "save",
  parentId,
  gitCommitOid: null,
  createdAt: 1_700_000_000 + id,
  bytes: 10,
  ...over,
});

// Keys are echoed with their numbers so the wording stays in the dictionaries.
const t = (key: string, params?: Record<string, string | number>) => (params?.n === undefined ? key : `${key}:${params.n}`);

describe("parseChange", () => {
  it("reads the counts and flags the host stored", () => {
    expect(parseChange('{"first":false,"cellsEdited":2,"packages":true}')).toMatchObject({ cellsEdited: 2, packages: true, first: false });
  });
  it("treats unreadable or odd values as no change", () => {
    for (const bad of ["", "nope", "null", "[]", '{"cellsAdded":"3","cellsEdited":-4}']) {
      const change = parseChange(bad);
      expect(change.cellsAdded + change.cellsEdited + change.cellsRemoved).toBe(0);
    }
  });
});

describe("describeChange", () => {
  it("joins what changed, with singular and plural wording", () => {
    const change = { ...parseChange("{}"), cellsEdited: 1, cellsAdded: 2, packages: true };
    expect(describeChange(change, t as never)).toBe(
      "revisions.change.edited.one:1 · revisions.change.added.many:2 · revisions.change.packages",
    );
  });
  it("says so for the first revision and for a change with nothing to count", () => {
    expect(describeChange({ ...parseChange("{}"), first: true }, t as never)).toBe("revisions.change.first");
    expect(describeChange(parseChange("{}"), t as never)).toBe("revisions.change.none");
    expect(describeChange({ ...parseChange("{}"), other: true }, t as never)).toBe("revisions.change.other");
  });
  it("prefers the name the user gave", () => {
    expect(revisionLabel(rev(1, null, { title: "Before refactor" }), t as never)).toBe("Before refactor");
  });
});

describe("revisionTree", () => {
  it("keeps a straight history on one line, newest first", () => {
    const tree = revisionTree([rev(1, null), rev(2, 1), rev(3, 2)]);
    expect(tree.map((e) => [e.revision.id, e.depth, e.head])).toEqual([
      [3, 0, true],
      [2, 0, false],
      [1, 0, false],
    ]);
  });

  it("opens a branch for the revisions a restore left behind", () => {
    // 1 -> 2 -> 3, then a restore of 1 gives 4, then 5 grows from 4.
    const tree = revisionTree([rev(1, null), rev(2, 1), rev(3, 2), rev(4, 1), rev(5, 4)]);
    const depth = Object.fromEntries(tree.map((e) => [e.revision.id, e.depth]));
    expect(depth).toEqual({ 5: 0, 4: 0, 1: 0, 3: 1, 2: 1 });
  });

  it("copes with a parent that was pruned and with an empty history", () => {
    expect(revisionTree([])).toEqual([]);
    expect(revisionTree([rev(5, 2), rev(6, 5)]).map((e) => e.depth)).toEqual([0, 0]);
  });

  it("never indents past the limit", () => {
    const list = [rev(1, null), rev(2, 1), rev(3, 1), rev(4, 3), rev(5, 3), rev(6, 5), rev(7, 5), rev(8, 7), rev(9, 7), rev(10, 1)];
    expect(Math.max(...revisionTree(list).map((e) => e.depth))).toBeLessThanOrEqual(3);
  });
});

describe("defaultBase", () => {
  it("compares with the parent, else with the revision just before", () => {
    const list = [rev(1, null), rev(2, 1), rev(3, 1)];
    expect(defaultBase(list, list[2])?.id).toBe(1);
    expect(defaultBase(list, list[0])).toBeUndefined();
    expect(defaultBase([rev(4, 99), rev(2, null)], rev(4, 99))?.id).toBe(2);
  });
});

describe("matchesSearch", () => {
  it("matches the label, source, commit and id, ignoring case", () => {
    const r = rev(7, null, { source: "git", gitCommitOid: "abcdef1234" });
    expect(matchesSearch(r, "Edited 2 cells", "EDITED")).toBe(true);
    expect(matchesSearch(r, "x", "git")).toBe(true);
    expect(matchesSearch(r, "x", "abcdef")).toBe(true);
    expect(matchesSearch(r, "x", "nothing")).toBe(false);
    expect(matchesSearch(r, "x", "  ")).toBe(true);
  });
});

describe("relativeTime", () => {
  it("says how long ago, in the interface language", () => {
    const now = 1_700_000_000;
    expect(relativeTime(now - 5, "en", now)).toBe("now");
    expect(relativeTime(now - 300, "en", now)).toBe("5 minutes ago");
    expect(relativeTime(now - 86400, "en", now)).toBe("yesterday");
    expect(relativeTime(now - 7200, "fr", now)).toBe("il y a 2 heures");
  });
});
