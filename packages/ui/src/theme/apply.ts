import type { ThemeMode, UserPreferences } from "../ports";
import { themeStore } from "../lib/theme-store";
import { sanitizeCodeFontFamily } from "../lib/preferences";

export const SYSTEM_MONO =
  'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';

/** The CSS `font-family` value for the code font setting: the system stack, or the sanitized name in front of it. */
export function codeFontStack(family: string): string {
  const name = sanitizeCodeFontFamily(family);
  return name === "system" ? SYSTEM_MONO : `"${name}", ${SYSTEM_MONO}`;
}

const media = (query: string) => window.matchMedia?.(query).matches ?? false;

const LEGACY_MODE: Record<UserPreferences["themeMode"], ThemeMode> = { auto: "system", light: "light", dark: "dark" };

/**
 * Writes the appearance preferences onto `root` (the `<html>` element in the app): preset, density,
 * contrast and animation attributes, the code font and zoom variables, the dark class and the
 * reduced-motion class. Safe to call again on every change.
 */
export function applyPreferencesToRoot(root: HTMLElement, prefs: UserPreferences): void {
  // The theme store owns the dark class of <html> (it also follows the OS live and feeds the first-paint script).
  if (root === document.documentElement && themeStore.mode() !== LEGACY_MODE[prefs.themeMode]) {
    themeStore.set(LEGACY_MODE[prefs.themeMode]);
  }
  const dark = prefs.themeMode === "dark" || (prefs.themeMode === "auto" && media("(prefers-color-scheme: dark)"));
  root.classList.toggle("dark", dark);
  root.dataset.theme = dark ? "dark" : "light";

  root.dataset.themePreset = prefs.themePreset;
  root.dataset.density = prefs.uiDensity;
  root.dataset.contrast =
    prefs.contrastMode === "system" ? (media("(prefers-contrast: more)") ? "high" : "default") : prefs.contrastMode;
  root.dataset.animations = prefs.animationsMode;
  root.classList.toggle(
    "reduce-motion",
    prefs.animationsMode === "reduced" || (prefs.animationsMode === "system" && media("(prefers-reduced-motion: reduce)")),
  );

  root.style.setProperty("--qs-code-font", codeFontStack(prefs.codeFontFamily));
  root.style.setProperty("--qs-code-font-size", `${prefs.codeFontSize}px`);
  root.style.setProperty("--qs-ui-zoom", String(prefs.uiZoom / 100));
}
