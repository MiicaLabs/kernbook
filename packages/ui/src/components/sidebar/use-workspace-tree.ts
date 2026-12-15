import { useCallback, useEffect, useRef, useState } from "react";
import { useTransport } from "../../context/transport-context";
import type { WorkspaceTreeNode } from "../../ports";

/**
 * The workspace tree, reloaded when the host reports a change. The previous tree stays on screen while a
 * reload runs, so selection and scroll position survive a refresh. Only the latest reload is applied.
 */
export function useWorkspaceTree() {
  const transport = useTransport();
  const [tree, setTree] = useState<WorkspaceTreeNode[]>([]);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const run = ++latest.current;
    try {
      const next = await transport.listWorkspaceTree();
      if (run !== latest.current) return;
      setTree(next);
      setError(null);
    } catch (err) {
      if (run === latest.current) setError(String(err));
    }
  }, [transport]);

  useEffect(() => {
    void reload();
    return transport.onWorkspaceTreeChanged(() => void reload());
  }, [transport, reload]);

  return { tree, error, reload };
}
