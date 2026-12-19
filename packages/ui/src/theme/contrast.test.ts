import { describe, expect, it } from "vitest";
import { PRESET_PALETTES } from "./presets";

// Vitest returns an empty string for `?raw` CSS, and the package has no Node typings: read the file through the Node global.
declare const process: { getBuiltinModule(id: "node:fs"): { readFileSync(path: URL, encoding: "utf8"): string } };
const tokensCss = process.getBuiltinModule("node:fs").readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf8");

type Vars = Record<string, string>;

/** The declarations of the rule with exactly this selector. */
function block(selector: string): Vars {
  const start = tokensCss.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`No rule for ${selector}`);
  const body = tokensCss.slice(tokensCss.indexOf("{", start) + 1, tokensCss.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/(--qs-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const PRESETS = ["miica-obsidian", "quiet-studio", "warm-paper", "high-contrast"] as const;

function tokens(preset: (typeof PRESETS)[number], dark: boolean, highContrast = false): Vars {
  return {
    ...block(":root"),
    ...(dark ? block("html.dark") : {}),
    ...(preset === "quiet-studio" ? {} : block(`html${dark ? "" : ":not(.dark)"}${dark ? ".dark" : ""}[data-theme-preset="${preset}"]`)),
    ...(highContrast && preset !== "high-contrast"
      ? block(`html${dark ? ".dark" : ":not(.dark)"}[data-contrast="high"]:not([data-theme-preset="high-contrast"])`)
      : {}),
  };
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ["surface", "surface-panel", "surface-card", "surface-inset", "surface-hover"] as const;
const TEXTS = ["on-surface", "on-surface-variant", "on-surface-muted"] as const;
const CONTAINERS = ["primary", "emerald", "amber", "terracotta", "sky", "error"] as const;

describe.each(PRESETS.flatMap((p) => [[p, false] as const, [p, true] as const]))("%s dark=%s", (preset, dark) => {
  const t = tokens(preset, dark);
  const v = (name: string) => t[`--qs-${name}`];

  it.each(TEXTS.flatMap((text) => SURFACES.map((surface) => [text, surface] as const)))(
    "%s reads on %s at 4.5:1",
    (text, surface) => expect(ratio(v(text), v(surface))).toBeGreaterThanOrEqual(4.5),
  );

  it.each(CONTAINERS)("on-%s-container reads on its container and on the card at 4.5:1", (name) => {
    expect(ratio(v(`on-${name}-container`), v(`${name}-container`))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(v(`on-${name}-container`), v("surface-card"))).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the primary button and the focus ring legible", () => {
    expect(ratio(v("on-primary"), v("primary"))).toBeGreaterThanOrEqual(4.5);
    for (const surface of ["surface", "surface-card", "surface-panel"]) {
      expect(ratio(v("primary"), v(surface))).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("strong borders", () => {
  it.each([false, true])("the high contrast preset draws AAA borders (dark=%s)", (dark) => {
    const t = tokens("high-contrast", dark);
    expect(ratio(t["--qs-divider"], t["--qs-surface-card"])).toBeGreaterThanOrEqual(7);
    expect(ratio(t["--qs-outline"], t["--qs-surface-card"])).toBeGreaterThanOrEqual(7);
  });

  it.each(PRESETS.flatMap((p) => [[p, false] as const, [p, true] as const]))(
    "the high contrast setting lifts the borders of %s to 3:1 (dark=%s)",
    (preset, dark) => {
      const t = tokens(preset, dark, true);
      expect(ratio(t["--qs-outline"], t["--qs-surface-card"])).toBeGreaterThanOrEqual(3);
      expect(ratio(t["--qs-divider"], t["--qs-surface-card"])).toBeGreaterThanOrEqual(3);
      expect(ratio(t["--qs-on-surface-muted"], t["--qs-surface-inset"])).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe("preview palettes", () => {
  it.each(PRESETS.flatMap((p) => [[p, false] as const, [p, true] as const]))("%s dark=%s matches tokens.css", (preset, dark) => {
    const t = tokens(preset, dark);
    for (const [key, value] of Object.entries(PRESET_PALETTES[preset][dark ? "dark" : "light"])) {
      expect(t[`--qs-${key}`], key).toBe(value);
    }
  });
});
