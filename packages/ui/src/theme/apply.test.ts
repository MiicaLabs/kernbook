// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { defaultUserPreferences } from "../lib/preferences";
import { applyPreferencesToRoot, codeFontStack, SYSTEM_MONO } from "./apply";

const apply = (patch: Partial<ReturnType<typeof defaultUserPreferences>>) => {
  const root = document.createElement("html");
  applyPreferencesToRoot(root, { ...defaultUserPreferences("en"), ...patch });
  return root;
};

describe("applyPreferencesToRoot", () => {
  it("sets the preset, density, contrast and animation attributes", () => {
    const root = apply({ themePreset: "warm-paper", uiDensity: "compact", contrastMode: "high", animationsMode: "default" });
    expect(root.dataset.themePreset).toBe("warm-paper");
    expect(root.dataset.density).toBe("compact");
    expect(root.dataset.contrast).toBe("high");
    expect(root.dataset.animations).toBe("default");
    expect(root.classList.contains("reduce-motion")).toBe(false);
  });

  it("sets the dark class from the mode and the reduced-motion class from the animation setting", () => {
    const root = apply({ themeMode: "dark", animationsMode: "reduced" });
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("reduce-motion")).toBe(true);
    expect(apply({ themeMode: "light" }).classList.contains("dark")).toBe(false);
  });

  it("sets the code font, its size and the zoom", () => {
    const root = apply({ codeFontFamily: "Fira Code", codeFontSize: 15, uiZoom: 110 });
    expect(root.style.getPropertyValue("--qs-code-font")).toBe(`"Fira Code", ${SYSTEM_MONO}`);
    expect(root.style.getPropertyValue("--qs-code-font-size")).toBe("15px");
    expect(root.style.getPropertyValue("--qs-ui-zoom")).toBe("1.1");
  });

  it("uses the system stack for the system font and never lets a custom name break out of the quotes", () => {
    expect(codeFontStack("system")).toBe(SYSTEM_MONO);
    expect(codeFontStack('x"; } body{background:url(//e)')).not.toMatch(/[;{}()]/);
  });
});
