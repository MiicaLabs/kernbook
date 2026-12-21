import { useCallback, useEffect, useRef, useState } from "react";
import { useTransport } from "../context/transport-context";
import type { VariableInfo } from "../ports";

/**
 * Tables and kernel variables for the Inspector. Read again when the workspace or the trust changes; when several
 * requests overlap the latest one wins, and `clear` drops any request still in flight.
 */
export function useVariables(trusted: boolean, workspaceDir: string | undefined) {
  const transport = useTransport();
  const [variables, setVariables] = useState<VariableInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);

  const clear = useCallback(() => {
    request.current += 1;
    setVariables([]);
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    const mine = ++request.current;
    if (!trusted) {
      setVariables([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const found = await transport.listVariables().catch(() => []);
    if (mine !== request.current) return;
    setVariables(found);
    setLoading(false);
  }, [transport, trusted]);

  useEffect(() => {
    void refresh();
  }, [refresh, workspaceDir]);

  return { variables, loading, refresh, clear };
}
