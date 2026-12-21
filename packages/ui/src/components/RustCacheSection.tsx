import { Sparkles } from "lucide-react";
import { useI18n } from "../i18n";
import { formatBytes } from "../lib/format-bytes";
import { Button } from "../kit";

/** The Inspector's cache footer. The Inspector mounts it only for a Rust cell and a cache that holds something. */
export function RustCacheSection({ bytes, onClear }: { bytes: number; onClear: () => void }) {
  const { t } = useI18n();
  return (
    <div
      data-testid="rust-cache-section"
      className="px-3 py-2 border-t border-divider flex items-center justify-between gap-2"
    >
      <span className="font-mono type-caption text-on-surface-muted tabular-nums whitespace-nowrap">
        {t("rustCache.label", { size: formatBytes(bytes) })}
      </span>
      <Button
        variant="quiet"
        size="pill-xs"
        data-testid="rust-cache-clear"
        onClick={onClear}
        className="px-2"
      >
        <Sparkles className="w-3 h-3" />
        <span>{t("rustCache.clear")}</span>
      </Button>
    </div>
  );
}
