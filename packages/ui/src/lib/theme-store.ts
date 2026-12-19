import { useSyncExternalStore } from "react";
import type { ThemeMode } from "../ports";

export const THEME_KEY = "kernbook-theme";
/** The theme preset, cached for the same first-paint script; the preferences document stays the source of truth. */
export const PRESET_KEY = "kernbook-theme-preset";
const DARK_QUERY = "(prefers-color-scheme: dark)";

const isMode = (value: unknown): value is ThemeMode =>
  value === "system" || value === "light" || value === "dark";

/**
 * The theme choice, kept in localStorage so the inline script of index.html can apply it before the first paint.
 * The `dark` class and `data-theme` on <html> follow it, and follow the OS live while the mode is `system`.
 */
export function createThemeStore() {
  const saved = localStorage.getItem(THEME_KEY);
  let mode: ThemeMode = isMode(saved) ? saved : "system";
  const listeners = new Set<() => void>();
  // jsdom has no matchMedia.
  const media = window.matchMedia?.(DARK_QUERY);
  const dark = () => mode === "dark" || (mode === "system" && !!media?.matches);

  const emit = () => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark());
    root.dataset.theme = dark() ? "dark" : "light";
    listeners.forEach((listener) => listener());
  };
  media?.addEventListener("change", emit);
  emit();

  return {
    mode: () => mode,
    dark,
    /** Whether the user, or the migration of the old dark preference, ever chose a mode. */
    chosen: () => isMode(localStorage.getItem(THEME_KEY)),
    set(next: ThemeMode) {
      mode = next;
      localStorage.setItem(THEME_KEY, next);
      emit();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const themeStore = createThemeStore();

export const useThemeMode = () => useSyncExternalStore(themeStore.subscribe, themeStore.mode);
/** Whether the page is dark right now, with `system` resolved. */
export const useDark = () => useSyncExternalStore(themeStore.subscribe, themeStore.dark);
