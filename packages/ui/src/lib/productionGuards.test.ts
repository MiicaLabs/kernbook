// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { installProductionGuards } from "./productionGuards";

const fire = (type: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
  document.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("installProductionGuards", () => {
  it("blocks the native context menu and the reload shortcuts in production", () => {
    const remove = installProductionGuards(document, true);
    expect(fire("contextmenu")).toBe(true);
    expect(fire("keydown", { key: "F5" })).toBe(true);
    expect(fire("keydown", { key: "r", metaKey: true })).toBe(true);
    expect(fire("keydown", { key: "R", ctrlKey: true, shiftKey: true })).toBe(true);
    remove();
    expect(fire("contextmenu")).toBe(false);
  });

  it("leaves copy, cut and paste alone", () => {
    const remove = installProductionGuards(document, true);
    for (const key of ["c", "x", "v"]) {
      expect(fire("keydown", { key, metaKey: true })).toBe(false);
      expect(fire("keydown", { key, ctrlKey: true })).toBe(false);
    }
    remove();
  });

  it("does nothing in development", () => {
    const remove = installProductionGuards(document, false);
    expect(fire("contextmenu")).toBe(false);
    expect(fire("keydown", { key: "F5" })).toBe(false);
    remove();
  });
});
