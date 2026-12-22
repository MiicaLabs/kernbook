import { useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import type { RuntimeStatusSummary } from "../ports";

/** Trusting or restricting the open folder; trusting a broad folder (home, Downloads, /tmp) asks a second time. */
export function useTrust(status: RuntimeStatusSummary | null, refreshStatus: () => Promise<unknown>) {
  const transport = useTransport();
  const { t } = useI18n();
  const [broadTrustAsk, setBroadTrustAsk] = useState(false);

  const toggleTrust = async (next: boolean, confirmBroad = false) => {
    if (next && status?.broad_workspace && !confirmBroad) {
      setBroadTrustAsk(true);
      return;
    }
    try {
      const ok = await transport.setWorkspaceTrust(next, confirmBroad);
      await refreshStatus();
      toast(ok ? t("app.trustedOn") : t("app.trustedOff"));
    } catch (err) {
      toast.error(String(err));
    }
  };

  return { broadTrustAsk, setBroadTrustAsk, toggleTrust };
}

export type Trust = ReturnType<typeof useTrust>;
