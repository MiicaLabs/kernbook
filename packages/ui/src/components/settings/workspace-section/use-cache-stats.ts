import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../../context/transport-context";
import { useI18n } from "../../../i18n";
import { formatBytes } from "../../../lib/format-bytes";
import type { CacheStats } from "../../../ports";

/** The output and runtime cache sizes, and the clears that report what they freed then read the sizes again. */
export function useCacheStats() {
  const { t } = useI18n();
  const transport = useTransport();
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [rustBytes, setRustBytes] = useState<number | null>(null);

  const refresh = useCallback(() => {
    transport.getCacheStats().then(setStats, () => setStats(null));
    transport.getRustCacheStatus().then((s) => setRustBytes(s.exists ? s.bytes : 0), () => setRustBytes(null));
  }, [transport]);
  useEffect(refresh, [refresh]);

  const clearOutput = async () => {
    try {
      toast.success(t("settings.caches.cleared", { size: formatBytes(await transport.clearOutputCache()) }));
    } catch (err) {
      toast.error(String(err));
    }
    refresh();
  };
  const clearRust = async () => {
    try {
      toast.success(t("settings.caches.rustCleared", { size: formatBytes(await transport.clearRustCache()) }));
    } catch (err) {
      toast.error(String(err));
    }
    refresh();
  };

  return { stats, rustBytes, clearOutput, clearRust };
}
