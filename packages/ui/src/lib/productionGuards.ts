/** True for the shortcuts that reload the page: F5, Cmd/Ctrl+R and Cmd/Ctrl+Shift+R. */
export const isReloadShortcut = (e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey">) =>
  e.key === "F5" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "r");

/**
 * Keeps the WebView's own chrome out of a production build: no native context menu (Reload, Inspect) and no
 * reload shortcut, which would wipe the in-memory notebook. Copy, cut and paste shortcuts are left alone.
 * A component that opens its own menu on `contextmenu` has already called `preventDefault`, so it is unaffected.
 * Does nothing outside production (`enabled` defaults to `import.meta.env.PROD`); returns the remover.
 */
export function installProductionGuards(
  target: Document = document,
  enabled: boolean = import.meta.env.PROD,
): () => void {
  if (!enabled) return () => {};
  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  const onKeyDown = (e: KeyboardEvent) => {
    if (isReloadShortcut(e)) e.preventDefault();
  };
  target.addEventListener("contextmenu", onContextMenu);
  target.addEventListener("keydown", onKeyDown, true);
  return () => {
    target.removeEventListener("contextmenu", onContextMenu);
    target.removeEventListener("keydown", onKeyDown, true);
  };
}
