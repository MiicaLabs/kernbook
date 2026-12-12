import { useEffect } from "react";
import type { KernbookTransport } from "../ports";

/** Calls `refresh` when the folder changes on disk and when the window regains focus. */
export function useWorkspaceWatch(transport: KernbookTransport, refresh: () => void) {
  useEffect(() => {
    const unsubscribe = transport.onWorkspaceFilesChanged(refresh);
    window.addEventListener("focus", refresh);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", refresh);
    };
  }, [transport, refresh]);
}
