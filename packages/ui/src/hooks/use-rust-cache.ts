import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { formatBytes } from "../lib/format-bytes";

/**
 * Size of the shared EvCxR cache, read while `active` (the open cell is Rust). `clear` empties it and reads the size
 * again straight away, so the cache section goes away instead of showing 0 B.
 */
export function useRustCache(active: boolean) {
  const transport = useTransport();
  const { t } = useI18n();
  const [bytes, setBytes] = useState(0);

  const refresh = useCallback(
    () => transport.getRustCacheStatus().then((status) => setBytes(status.bytes), () => setBytes(0)),
    [transport],
  );
  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);

  const clear = useCallback(async () => {
    try {
      const freed = await transport.clearRustCache();
      toast.success(t("rustCache.cleared", { size: formatBytes(freed) }));
    } catch (err) {
      toast.error(String(err));
    }
    await refresh();
  }, [transport, refresh, t]);

  return { bytes, refresh, clear };
}
