// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  clampWidth,
  createLayoutStore,
  DEFAULT_WIDTHS,
  fitWidths,
  LAYOUT_KEY,
  MAX_SIDEBAR,
  MIN_CENTER,
  MIN_SIDEBAR,
} from "./layout-store";

const both = { left: true, right: true };

beforeEach(() => localStorage.clear());

describe("fitWidths", () => {
  it("keeps the widths when the window is wide enough", () => {
    expect(fitWidths({ left: 300, right: 300 }, both, 1600)).toEqual({ left: 300, right: 300 });
  });

  it("always leaves the editor 420 px", () => {
    for (const viewport of [900, 1000, 1280]) {
      const fit = fitWidths({ left: MAX_SIDEBAR, right: MAX_SIDEBAR }, both, viewport);
      expect(viewport - fit.left - fit.right).toBeGreaterThanOrEqual(MIN_CENTER);
    }
  });

  it("ignores a closed sidebar", () => {
    const fit = fitWidths({ left: 400, right: 400 }, { left: true, right: false }, 900);
    expect(fit.left).toBe(400);
    expect(900 - fit.left).toBeGreaterThanOrEqual(MIN_CENTER);
  });

  it("shares what is left when both sidebars are open and the window shrinks", () => {
    expect(fitWidths({ left: 230, right: 270 }, both, 800)).toEqual({ left: 200, right: MIN_SIDEBAR });
  });

  it("never goes under the minimum, even in a tiny window", () => {
    expect(fitWidths({ left: 230, right: 270 }, both, 300)).toEqual({ left: MIN_SIDEBAR, right: MIN_SIDEBAR });
  });
});

describe("clampWidth", () => {
  it("stops a drag at the window limit and at the minimum", () => {
    const widths = { left: 230, right: 270 };
    expect(clampWidth("left", 5000, widths, { left: true, right: false }, 700)).toBe(700 - MIN_CENTER);
    expect(clampWidth("left", 10, widths, both, 1600)).toBe(MIN_SIDEBAR);
  });
});

describe("layout store", () => {
  it("saves widths as chosen and restores them", () => {
    const store = createLayoutStore();
    expect(store.get()).toEqual(DEFAULT_WIDTHS);
    store.set("left", 301.6);
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "")).toEqual({ left: 302, right: DEFAULT_WIDTHS.right });
    expect(createLayoutStore().get().left).toBe(302);
    store.reset("left");
    expect(store.get()).toEqual(DEFAULT_WIDTHS);
  });

  it("falls back to the defaults on a corrupt value", () => {
    localStorage.setItem(LAYOUT_KEY, "{nope");
    expect(createLayoutStore().get()).toEqual(DEFAULT_WIDTHS);
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ left: "x", right: 1 }));
    expect(createLayoutStore().get()).toEqual(DEFAULT_WIDTHS);
  });
});
