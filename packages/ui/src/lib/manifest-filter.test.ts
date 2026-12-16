import { describe, expect, it } from "vitest";
import { isIgnored } from "./manifest-filter";

describe("isIgnored", () => {
  const root = "/w";
  it("hides a listed file or folder and what lies under it", () => {
    expect(isIgnored(root, "/w/drafts", ["drafts"])).toBe(true);
    expect(isIgnored(root, "/w/drafts/a.md", ["./drafts/"])).toBe(true);
    expect(isIgnored(root, "/w/a/b.md", ["a/b.md"])).toBe(true);
  });
  it("keeps similarly named siblings and paths outside the root", () => {
    expect(isIgnored(root, "/w/drafts2/a.md", ["drafts"])).toBe(false);
    expect(isIgnored(root, "/x/drafts/a.md", ["drafts"])).toBe(false);
    expect(isIgnored(root, "/w/a.md", [""])).toBe(false);
  });
});
