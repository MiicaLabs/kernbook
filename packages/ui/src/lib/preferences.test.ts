import { describe, expect, it } from "vitest";
import { defaultUserPreferences, parseUserPreferences, sanitizeCodeFontFamily } from "./preferences";

describe("parseUserPreferences", () => {
  it("returns the defaults for nothing or for broken JSON", () => {
    expect(parseUserPreferences(null, "en-US")).toEqual(defaultUserPreferences("en-US"));
    expect(parseUserPreferences("{oops", "en-US")).toEqual(defaultUserPreferences("en-US"));
    expect(parseUserPreferences("[1]", "en-US")).toEqual(defaultUserPreferences("en-US"));
  });

  it("detects French from the navigator language on first launch", () => {
    expect(parseUserPreferences(null, "fr-FR").locale).toBe("fr");
    expect(parseUserPreferences(null, "de-DE").locale).toBe("en");
    expect(parseUserPreferences(JSON.stringify({ locale: "en" }), "fr-FR").locale).toBe("en");
  });

  it("migrates the legacy keys", () => {
    const prefs = parseUserPreferences(JSON.stringify({ dark: true, reduceMotion: true, fullWidth: true }));
    expect(prefs.themeMode).toBe("dark");
    expect(prefs.animationsMode).toBe("reduced");
    expect(prefs.canvasWidth).toBe("full");
  });

  it("lets the new keys win over the legacy ones", () => {
    const prefs = parseUserPreferences(JSON.stringify({ dark: true, themeMode: "light" }));
    expect(prefs.themeMode).toBe("light");
  });

  it("drops the execution counter keys and unknown keys", () => {
    const prefs = parseUserPreferences(JSON.stringify({ showCounters: true, showExecutionCounters: true, nope: 1 }));
    expect(prefs).toEqual(defaultUserPreferences("en"));
    expect("showExecutionCounters" in prefs || "showCounters" in prefs || "nope" in prefs).toBe(false);
  });

  it("falls back per field and sanitizes the font", () => {
    const prefs = parseUserPreferences(
      JSON.stringify({ uiZoom: 150, tabSize: 2, codeFontFamily: "Fira Code; }", themePreset: "neon" }),
    );
    expect(prefs.uiZoom).toBe(100);
    expect(prefs.tabSize).toBe(2);
    expect(prefs.codeFontFamily).toBe("Fira Code");
    expect(prefs.themePreset).toBe("quiet-studio");
  });

  it("defaults the JavaScript package manager to pnpm and keeps only known managers", () => {
    expect(defaultUserPreferences("en").jsPackageManager).toBe("pnpm");
    expect(parseUserPreferences(JSON.stringify({ jsPackageManager: "bun" })).jsPackageManager).toBe("bun");
    expect(parseUserPreferences(JSON.stringify({ jsPackageManager: "yarn" })).jsPackageManager).toBe("pnpm");
  });

  it("keeps favorites as distinct path strings", () => {
    expect(parseUserPreferences(JSON.stringify({ favoriteNotebooks: ["/a.md", 3, "", "/a.md", "/b.md"] })).favoriteNotebooks).toEqual(["/a.md", "/b.md"]);
    expect(parseUserPreferences(JSON.stringify({ favoriteNotebooks: "/a.md" })).favoriteNotebooks).toEqual([]);
  });
});

describe("sanitizeCodeFontFamily", () => {
  it("keeps letters, digits, spaces and hyphens", () => {
    expect(sanitizeCodeFontFamily("  Fira-Code 2 ")).toBe("Fira-Code 2");
  });
  it.each([["a;b", "ab"], ["a}b{", "ab"], ['x"y\'z', "xyz"], ["Mono(url(http://x))", "Monourlhttpx"]])(
    "strips CSS control characters from %s",
    (input, expected) => expect(sanitizeCodeFontFamily(input)).toBe(expected),
  );
  it("caps the length and maps empty to system", () => {
    expect(sanitizeCodeFontFamily("a".repeat(80))).toHaveLength(40);
    expect(sanitizeCodeFontFamily(";;;")).toBe("system");
  });
});
