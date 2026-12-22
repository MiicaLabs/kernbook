import { useEffect, useRef } from "react";
import { shortcutOf, type ShortcutId } from "../lib/shortcuts";

/**
 * The app's keyboard shortcuts. The key handler is registered once and reads the latest actions through a ref;
 * every shortcut but the palette's own closes an open palette first.
 */
export function useShortcuts(actions: Record<ShortcutId, () => void>, closePalette: () => void) {
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const closeRef = useRef(closePalette);
  closeRef.current = closePalette;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const id = shortcutOf(e);
      if (!id) return;
      e.preventDefault();
      if (e.repeat) return;
      if (id !== "palette") closeRef.current();
      actionsRef.current[id]();
    };
    // Capture phase: the editor must never swallow a shortcut.
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);
}
