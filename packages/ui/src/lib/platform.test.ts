// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentPlatform, modKey } from "./platform";
import { shortcutLabel, shortcutOf } from "./shortcuts";

const as = (platform: string) => vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
afterEach(() => vi.restoreAllMocks());

describe("platform shortcuts", () => {
  it("uses ⌘ and metaKey on macOS", () => {
    as("MacIntel");
    expect(currentPlatform()).toBe("mac");
    expect(modKey()).toBe("⌘");
    expect(shortcutLabel("palette")).toBe("⌘P");
    expect(shortcutLabel("saveAs")).toBe("⇧⌘S");
    expect(shortcutOf(key({ key: "p", metaKey: true }))).toBe("palette");
    expect(shortcutOf(key({ key: "p", ctrlKey: true }))).toBeUndefined();
  });

  it("uses Ctrl and ctrlKey on Linux", () => {
    as("Linux x86_64");
    expect(currentPlatform()).toBe("linux");
    expect(modKey()).toBe("Ctrl");
    expect(shortcutLabel("palette")).toBe("Ctrl+P");
    expect(shortcutLabel("saveAs")).toBe("Ctrl+Shift+S");
    expect(shortcutOf(key({ key: "p", ctrlKey: true }))).toBe("palette");
    expect(shortcutOf(key({ key: "p", metaKey: true }))).toBeUndefined();
    expect(shortcutOf(key({ key: "p", ctrlKey: true, altKey: true }))).toBeUndefined();
  });
});
