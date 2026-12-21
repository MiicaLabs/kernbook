import { useEffect, useState } from "react";
import { useTransport } from "../context/transport-context";
import type { UpdateCheckResult } from "../ports";

/** One quiet, read-only release check once preferences allow it; every failure stays silent. */
export function useUpdateCheck(enabled: boolean) {
  const transport = useTransport();
  const [update, setUpdate] = useState<UpdateCheckResult | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    transport.checkForUpdates().then(setUpdate, () => {});
  }, [transport, enabled]);
  return { update, dismissed, dismiss: setDismissed };
}
