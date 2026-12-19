import { useEffect, useState } from "react";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { formatBytes } from "../lib/format-bytes";
import type { KernelUsage } from "../ports";

const POLL_MS = 3000;

/** "RAM 412 MB · CPU 3%" for the running kernel; sampled every 3 s while the window is visible, hidden otherwise. */
export function KernelUsageMeter({ running }: { running: boolean }) {
  const { t } = useI18n();
  const transport = useTransport();
  const [usage, setUsage] = useState<KernelUsage | null>(null);

  useEffect(() => {
    if (!running) {
      setUsage(null);
      return;
    }
    let alive = true;
    const sample = () => {
      if (document.hidden) return;
      transport.kernelUsage().then(
        (next) => alive && setUsage(next),
        () => alive && setUsage(null),
      );
    };
    sample();
    const timer = window.setInterval(sample, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [running, transport]);

  if (!usage) return null;
  return (
    <span
      data-testid="kernel-usage"
      title={t("usage.title")}
      className="hidden items-center gap-2 rounded-full border border-divider px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-on-surface-variant lg:inline-flex"
    >
      <span>{t("usage.ram", { value: formatBytes(usage.rss_bytes) })}</span>
      <span aria-hidden className="text-on-surface-muted">·</span>
      <span>{t("usage.cpu", { value: String(Math.round(usage.cpu_percent)) })}</span>
    </span>
  );
}
