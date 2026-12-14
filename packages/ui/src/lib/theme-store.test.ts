// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../../../../apps/desktop/index.html?raw";
import { createThemeStore, THEME_KEY } from "./theme-store";

/** A matchMedia whose answer the test can flip, like the OS switching between light and dark. */
function stubMedia(matches: boolean) {
  const media = {
    matches,
    listeners: new Set<() => void>(),
    addEventListener: (_: string, cb: () => void) => media.listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => media.listeners.delete(cb),
    setOs(next: boolean) {
      media.matches = next;
      media.listeners.forEach((cb) => cb());
    },
  };
  window.matchMedia = vi.fn(() => media) as unknown as typeof window.matchMedia;
  return media;
}

const isDark = () => document.documentElement.classList.contains("dark");

beforeEach(() => localStorage.clear());
afterEach(() => document.documentElement.classList.remove("dark"));

describe("theme store", () => {
  it("starts on system and follows the OS live", () => {
    const media = stubMedia(false);
    const store = createThemeStore();
    expect(store.mode()).toBe("system");
    expect(isDark()).toBe(false);

    const seen = vi.fn();
    store.subscribe(seen);
    media.setOs(true);
    expect(isDark()).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(store.dark()).toBe(true);
    expect(seen).toHaveBeenCalled();

    media.setOs(false);
    expect(isDark()).toBe(false);
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("ignores the OS once light or dark is chosen", () => {
    const media = stubMedia(true);
    const store = createThemeStore();
    expect(isDark()).toBe(true);
    store.set("light");
    expect(isDark()).toBe(false);
    media.setOs(false);
    media.setOs(true);
    expect(isDark()).toBe(false);
    store.set("dark");
    media.setOs(false);
    expect(isDark()).toBe(true);
  });

  it("keeps the choice for the next launch", () => {
    stubMedia(false);
    createThemeStore().set("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    const next = createThemeStore();
    expect(next.mode()).toBe("dark");
    expect(next.chosen()).toBe(true);
  });

  it("treats an unknown saved value as system", () => {
    stubMedia(false);
    localStorage.setItem(THEME_KEY, "sepia");
    const store = createThemeStore();
    expect(store.mode()).toBe("system");
    expect(store.chosen()).toBe(false);
  });
});

describe("pre-paint script of index.html", () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? "";
  const run = (stored: string | null, os: boolean) => {
    localStorage.clear();
    if (stored) localStorage.setItem(THEME_KEY, stored);
    stubMedia(os);
    document.documentElement.classList.remove("dark");
    new Function(script)();
    return isDark();
  };

  it("resolves the saved mode and the OS before the app loads", () => {
    expect(script).not.toBe("");
    expect(run(null, true)).toBe(true);
    expect(run("system", false)).toBe(false);
    expect(run("light", true)).toBe(false);
    expect(run("dark", false)).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
