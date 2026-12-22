import { HardDrive } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useI18n } from "../../../i18n";
import { formatBytes } from "../../../lib/format-bytes";
import { Button } from "../../../kit";
import { ConfirmDialog } from "../../ConfirmDialog";
import { InsetRow } from "../kit";
import { useCacheStats } from "./use-cache-stats";

/** The caches Kernbook keeps, with their size and, where it can, a button that clears them. */
export function Caches() {
  const { t } = useI18n();
  const { stats, rustBytes, clearOutput, clearRust } = useCacheStats();
  const [confirming, setConfirming] = useState(false);

  if (!stats) return <p className="type-body text-on-surface-muted">{t("settings.caches.loading")}</p>;
  return (
    <div className="flex flex-col gap-2" data-testid="cache-stats">
      <CacheRow label={t("settings.caches.output")} path={stats.output_cache_path} bytes={stats.output_cache_bytes}>
        <Button
          variant="surface"
          data-testid="cache-clear-output"
          onClick={() => setConfirming(true)}
          size="pill" className="w-fit shrink-0"
        >
          {t("settings.caches.clear")}
        </Button>
      </CacheRow>
      {stats.runtime_caches.map((cache) => (
        <CacheRow key={cache.path} label={cache.label} path={cache.path} bytes={cache.bytes} />
      ))}
      {rustBytes !== null && rustBytes > 0 && (
        <CacheRow label={t("settings.caches.rust")} bytes={rustBytes}>
          <Button
            variant="surface"
            data-testid="cache-clear-rust"
            onClick={() => void clearRust()}
            size="pill" className="w-fit shrink-0"
          >
            {t("settings.caches.clearRust")}
          </Button>
        </CacheRow>
      )}
      <ConfirmDialog
        open={confirming}
        title={t("settings.caches.confirmTitle")}
        description={t("settings.caches.confirmBody")}
        confirmLabel={t("settings.caches.clear")}
        confirmTestId="cache-clear-confirm"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          void clearOutput();
        }}
      />
    </div>
  );
}

function CacheRow({ label, path, bytes, children }: { label: string; path?: string; bytes: number; children?: ReactNode }) {
  return (
    <InsetRow icon={<HardDrive />} action={children}>
      <p className="flex items-baseline gap-2 type-body font-medium text-on-surface">
        {label} <span className="font-mono type-label font-normal tabular-nums text-on-surface-variant">{formatBytes(bytes)}</span>
      </p>
      {path && <p className="truncate font-mono type-caption text-on-surface-muted" title={path}>{path}</p>}
    </InsetRow>
  );
}
