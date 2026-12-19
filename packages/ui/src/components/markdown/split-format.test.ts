import { describe, expect, it } from "vitest";
import { applyFormat } from "./split-format";

describe("applyFormat", () => {
  it("wraps the selection and keeps it selected", () => {
    expect(applyFormat("a word here", 2, 6, { kind: "wrap", before: "**", after: "**", placeholder: "bold" })).toEqual({
      text: "a **word** here",
      start: 4,
      end: 8,
    });
  });

  it("inserts a selected placeholder when nothing is selected", () => {
    expect(applyFormat("ab", 1, 1, { kind: "wrap", before: "`", after: "`", placeholder: "code" })).toEqual({
      text: "a`code`b",
      start: 2,
      end: 6,
    });
  });

  it("prefixes every line the selection touches", () => {
    expect(applyFormat("one\ntwo\nthree", 1, 6, { kind: "line", prefix: "- " })).toEqual({
      text: "- one\n- two\nthree",
      start: 3,
      end: 10,
    });
  });

  it("puts a block after a blank line", () => {
    expect(applyFormat("text", 4, 4, { kind: "block", text: "---\n" }).text).toBe("text\n\n---\n");
    expect(applyFormat("", 0, 0, { kind: "block", text: "---\n" }).text).toBe("---\n");
    expect(applyFormat("a\n\n", 3, 3, { kind: "block", text: "---\n" }).text).toBe("a\n\n---\n");
  });
});
