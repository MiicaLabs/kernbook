import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("lets a type-scale step replace a Tailwind text size, and keeps the text colour", () => {
    expect(cn("text-sm text-on-surface", "type-label")).toBe("text-on-surface type-label");
    expect(cn("type-caption", "type-body")).toBe("type-body");
    expect(cn("type-label text-on-surface-muted")).toBe("type-label text-on-surface-muted");
  });
});
