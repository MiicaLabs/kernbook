import { describe, expect, it } from "vitest";
import { diffLines, diffStats, foldUnchanged, sideBySide, wordSegments } from "./diff";

const kinds = (a: string, b: string) => diffLines(a, b).map((r) => `${r.kind}:${r.text}`);

describe("diffLines", () => {
  it("keeps equal texts as unchanged lines with both numbers", () => {
    const rows = diffLines("a\nb", "a\nb");
    expect(rows.every((r) => r.kind === "same")).toBe(true);
    expect(rows.map((r) => [r.oldNo, r.newNo])).toEqual([[1, 1], [2, 2]]);
  });

  it("finds an added, a removed and a changed line", () => {
    expect(kinds("a\nb\nc", "a\nb\nc\nd")).toEqual(["same:a", "same:b", "same:c", "add:d"]);
    expect(kinds("a\nb\nc", "a\nc")).toEqual(["same:a", "del:b", "same:c"]);
    expect(kinds("a\nb\nc", "a\nB\nc")).toEqual(["same:a", "del:b", "add:B", "same:c"]);
  });

  it("numbers lines on each side separately", () => {
    const rows = diffLines("a\nb\nc", "a\nc\nd");
    const del = rows.find((r) => r.kind === "del");
    const add = rows.find((r) => r.kind === "add");
    expect(del).toMatchObject({ text: "b", oldNo: 2 });
    expect(del?.newNo).toBeUndefined();
    expect(add).toMatchObject({ text: "d", newNo: 3 });
    expect(rows.find((r) => r.text === "c")).toMatchObject({ oldNo: 3, newNo: 2 });
  });

  it("handles empty sides and Windows line endings", () => {
    expect(kinds("", "a")).toEqual(["add:a"]);
    expect(kinds("a", "")).toEqual(["del:a"]);
    expect(diffLines("", "")).toEqual([]);
    expect(kinds("a\r\nb", "a\nb")).toEqual(["same:a", "same:b"]);
  });

  it("marks only the changed words of a modified line", () => {
    const rows = diffLines("let total = 1;", "let total = 22;");
    const del = rows.find((r) => r.kind === "del");
    const add = rows.find((r) => r.kind === "add");
    expect(del?.segments?.filter((s) => s.changed).map((s) => s.text)).toEqual(["1"]);
    expect(add?.segments?.filter((s) => s.changed).map((s) => s.text)).toEqual(["22"]);
    expect(add?.segments?.map((s) => s.text).join("")).toBe("let total = 22;");
  });

  it("does not mark words when two lines share nothing", () => {
    const rows = diffLines("alpha", "!!");
    expect(rows.find((r) => r.kind === "add")?.segments).toBeUndefined();
  });

  it("still returns a correct diff for a very large text", () => {
    const big = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
    const changed = [...big];
    changed[1500] = "different";
    const stats = diffStats(diffLines(big.join("\n"), changed.join("\n")));
    expect(stats).toEqual({ added: 1, removed: 1 });
    const unrelated = diffStats(diffLines(big.join("\n"), big.map((l) => `${l}!`).join("\n")));
    expect(unrelated.added).toBe(3000);
    expect(unrelated.removed).toBe(3000);
  });
});

describe("wordSegments", () => {
  it("keeps the whole line when nothing changed", () => {
    expect(wordSegments("a b", "a b")).toEqual({
      old: [{ text: "a b", changed: false }],
      new: [{ text: "a b", changed: false }],
    });
  });
});

describe("sideBySide", () => {
  it("puts a removed line opposite the line that replaces it", () => {
    const rows = sideBySide(diffLines("a\nb\nc", "a\nB\nc"));
    expect(rows).toHaveLength(3);
    expect(rows[1].left?.text).toBe("b");
    expect(rows[1].right?.text).toBe("B");
  });

  it("leaves one side empty for a pure addition or removal", () => {
    const added = sideBySide(diffLines("a", "a\nb"));
    expect(added[1].left).toBeUndefined();
    expect(added[1].right?.text).toBe("b");
    const removed = sideBySide(diffLines("a\nb", "a"));
    expect(removed[1].right).toBeUndefined();
  });
});

describe("foldUnchanged", () => {
  it("hides long unchanged stretches and keeps the context around a change", () => {
    const old = Array.from({ length: 20 }, (_, i) => `l${i}`);
    const next = [...old];
    next[10] = "x";
    const folded = foldUnchanged(diffLines(old.join("\n"), next.join("\n")), 2);
    const folds = folded.filter((f) => f.type === "fold");
    expect(folds).toHaveLength(2);
    expect(folds.map((f) => (f.type === "fold" ? f.hidden : 0))).toEqual([8, 7]);
    // Two lines either side, the removed line and the added line.
    expect(folded.filter((f) => f.type === "row")).toHaveLength(6);
  });

  it("folds nothing when the text is short", () => {
    expect(foldUnchanged(diffLines("a\nb", "a\nc")).every((f) => f.type === "row")).toBe(true);
  });
});
