// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { createExtensions } from "../extensions";
import { isHttpUrl, isSafeHref, sanitizeHtml, tidyMarkdown } from "../sanitize";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

const roundTrip = (markdown: string) => {
  editor = new Editor({ extensions: createExtensions(() => undefined), content: markdown, contentType: "markdown" });
  return tidyMarkdown(editor.getMarkdown());
};

describe("markdown round trip", () => {
  it.each([
    ["headings", "# One\n\n## Two\n\n### Three"],
    ["nested lists", "- a\n  - nested\n    - deeper\n- b\n\n1. one\n2. two"],
    ["task checkboxes", "- [ ] open\n- [x] done"],
    ["callouts", "> [!NOTE]\n> Remember this\n\n> [!TIP]\n> A tip\n\n> [!WARNING]\n> Careful"],
    ["plain quote", "> just a quote"],
    ["GFM table", "| a   | b   |\n| --- | --- |\n| 1   | 2   |"],
    ["inline marks", "**bold** *italic* ~~strike~~ `code` [link](https://example.com)"],
    ["divider and fence", "above\n\n---\n\n```rust\nfn main() {}\n\nlet x = 1;\n```"],
  ])("keeps %s byte for byte", (_name, markdown) => {
    const out = roundTrip(markdown);
    expect(out).toBe(markdown);
    expect(out).not.toMatch(/<[a-z][^>]*>|"type":/i);
  });

  it("keeps a relative link and a mailto link", () => {
    const markdown = "[doc](./notes.md) [me](mailto:a@b.co)";
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it("is stable on a second pass", () => {
    const once = roundTrip("# T\n\n- [x] a\n\n> [!WARNING]\n> w\n\n| a | b |\n| - | - |\n| 1 | 2 |");
    expect(roundTrip(once)).toBe(once);
  });

  it("serializes an empty document as an empty string", () => {
    expect(roundTrip("")).toBe("");
  });
});

describe("sanitize", () => {
  it("drops scripts, event handlers and unsafe URLs from pasted HTML", () => {
    const out = sanitizeHtml(
      '<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)" onclick="x()">x</a><a href=" jav\tascript:1">y</a><p>ok</p>',
    );
    expect(out).not.toMatch(/script|onerror|onclick|javascript/i);
    expect(out).toContain("<p>ok</p>");
  });

  it("classifies URLs", () => {
    expect(isSafeHref("https://a.b")).toBe(true);
    expect(isSafeHref("./a.md")).toBe(true);
    for (const bad of ["javascript:1", " JavaScript:1", "vbscript:1", "file:///etc/passwd", "data:text/html,x"]) {
      expect(isSafeHref(bad)).toBe(false);
    }
    expect(isHttpUrl("https://a.b/c")).toBe(true);
    expect(isHttpUrl("mailto:a@b.c")).toBe(false);
    expect(isHttpUrl("example.com")).toBe(false);
  });
});
