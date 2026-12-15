import { useSyncExternalStore } from "react";

export type Side = "left" | "right";
export type Widths = Record<Side, number>;

export const LAYOUT_KEY = "kernbook-layout";
/** The editor in the middle never gets narrower than this. */
export const MIN_CENTER = 420;
export const MIN_SIDEBAR = 180;
export const MAX_SIDEBAR = 480;
export const DEFAULT_WIDTHS: Widths = { left: 230, right: 270 };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** The widest `side` may be so that both open sidebars leave `MIN_CENTER` for the editor; the left one has priority. */
export function maxWidth(side: Side, widths: Widths, open: Record<Side, boolean>, viewport: number) {
  const room = viewport - MIN_CENTER;
  const limit = side === "left" ? room - (open.right ? MIN_SIDEBAR : 0) : room - (open.left ? widths.left : 0);
  return Math.max(MIN_SIDEBAR, Math.min(MAX_SIDEBAR, limit));
}

/** The widths to draw: the saved ones, narrowed until the editor keeps `MIN_CENTER`. */
export function fitWidths(widths: Widths, open: Record<Side, boolean>, viewport: number): Widths {
  const left = clamp(widths.left, MIN_SIDEBAR, maxWidth("left", widths, open, viewport));
  const right = clamp(widths.right, MIN_SIDEBAR, maxWidth("right", { ...widths, left }, open, viewport));
  return { left, right };
}

/** `width` for `side`, kept between `MIN_SIDEBAR` and what the window allows. */
export const clampWidth = (side: Side, width: number, widths: Widths, open: Record<Side, boolean>, viewport: number) =>
  clamp(width, MIN_SIDEBAR, maxWidth(side, widths, open, viewport));

function read(): Widths {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null");
    const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
    return ok(saved?.left) && ok(saved?.right) ? { left: saved.left, right: saved.right } : DEFAULT_WIDTHS;
  } catch {
    return DEFAULT_WIDTHS;
  }
}

/** The sidebar widths the user chose; they are kept as chosen, and clamped to the window when drawn. */
export function createLayoutStore() {
  let widths = read();
  const listeners = new Set<() => void>();
  const update = (next: Widths) => {
    widths = next;
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(widths));
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => widths,
    set: (side: Side, width: number) => update({ ...widths, [side]: Math.round(width) }),
    reset: (side: Side) => update({ ...widths, [side]: DEFAULT_WIDTHS[side] }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const layoutStore = createLayoutStore();

export const useSavedWidths = () => useSyncExternalStore(layoutStore.subscribe, layoutStore.get);

const subscribeResize = (cb: () => void) => {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
};
export const useViewportWidth = () => useSyncExternalStore(subscribeResize, () => window.innerWidth);
