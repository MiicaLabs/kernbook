// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { defaultUserPreferences } from "../lib/preferences";
import { PRESET_KEY } from "../lib/theme-store";
import { applyPreferencesToRoot, codeFontStack, followPreferences, SYSTEM_MONO } from "./apply";

const apply = (patch: Partial<ReturnType<typeof defaultUserPreferences>>) => {
  const root = document.createElement("html");
  applyPreferencesToRoot(root, { ...defaultUserPreferences("en"), ...patch });
  return root;
};

describe("applyPreferencesToRoot", () => {
  it("sets the preset, density, contrast and animation attributes", () => {
    const root = apply({ themePreset: "warm-paper", uiDensity: "compact", contrastMode: "high", animationsMode: "default" });
    expect(root.dataset.themePreset).toBe("warm-paper");
    expect(apply({ locale: "fr" }).lang).toBe("fr");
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

describe("followPreferences", () => {
  it("re-applies the System animation setting when the OS motion preference changes, until unsubscribed", () => {
    let reduce = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        return query === "(prefers-reduced-motion: reduce)" && reduce;
      },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    }));
    const root = document.createElement("html");
    const stop = followPreferences(root, { ...defaultUserPreferences("en"), animationsMode: "system" });
    expect(root.classList.contains("reduce-motion")).toBe(false);
    reduce = true;
    listeners.forEach((fn) => fn());
    expect(root.classList.contains("reduce-motion")).toBe(true);
    stop();
    expect(listeners.size).toBe(0);
    vi.unstubAllGlobals();
  });
});

describe("first-paint cache", () => {
  it("stores the preset of the page for the index.html script, but not for a detached root", () => {
    localStorage.removeItem(PRESET_KEY);
    apply({ themePreset: "high-contrast" });
    expect(localStorage.getItem(PRESET_KEY)).toBeNull();
    applyPreferencesToRoot(document.documentElement, { ...defaultUserPreferences("en"), themePreset: "warm-paper" });
    expect(localStorage.getItem(PRESET_KEY)).toBe("warm-paper");
  });
});
