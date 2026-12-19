import { useSyncExternalStore } from "react";

type State = { cellId: string | null; target: HTMLElement | null };

/**
 * The cell whose output is mirrored in the inspector, and the inspector element that hosts it.
 * The cell portals a second copy of its output into `target`, so the live run shows in both places.
 */
export function createMirrorStore() {
  let state: State = { cellId: null, target: null };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<State>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => state,
    toggle: (cellId: string) => set({ cellId: state.cellId === cellId ? null : cellId }),
    clear: () => set({ cellId: null }),
    setTarget: (target: HTMLElement | null) => {
      if (state.target !== target) set({ target });
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const mirrorStore = createMirrorStore();

export const useMirror = () => useSyncExternalStore(mirrorStore.subscribe, mirrorStore.get);
