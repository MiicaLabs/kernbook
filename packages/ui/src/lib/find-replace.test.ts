import { describe, expect, it } from "vitest";
import { findMatches, replaceAt, replaceEvery } from "./find-replace";

const cells = [
  { id: "a", source: "select Name from t; -- name" },
  { id: "b", source: "print(name)" },
];

describe("find and replace", () => {
  it("finds plain text across cells, with or without case", () => {
    expect(findMatches(cells, "name", false)).toEqual([
      { cellId: "a", index: 7 },
      { cellId: "a", index: 23 },
      { cellId: "b", index: 6 },
    ]);
    expect(findMatches(cells, "name", true)).toHaveLength(2);
    expect(findMatches(cells, "", false)).toEqual([]);
    expect(findMatches([{ id: "x", source: "a.b" }], ".", false)).toEqual([{ cellId: "x", index: 1 }]);
  });

  it("replaces one match or all of them without matching inside a replacement", () => {
    expect(replaceAt("print(name)", 6, 4, "user")).toBe("print(user)");
    expect(replaceEvery("Name name", "name", "full name", false)).toBe("full name full name");
    expect(replaceEvery("aaa", "aa", "b", true)).toBe("ba");
    expect(replaceEvery("x", "", "y", true)).toBe("x");
  });
});
