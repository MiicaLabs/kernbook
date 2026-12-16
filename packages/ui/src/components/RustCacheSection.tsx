import { Sparkles } from "lucide-react";
import { useI18n } from "../i18n";
import { formatBytes } from "../lib/format-bytes";
import { Button } from "../primitives/button";

/** The Inspector's cache footer. The Inspector mounts it only for a Rust cell and a cache that holds something. */
export function RustCacheSection({ bytes, onClear }: { bytes: number; onClear: () => void }) {
  const { t } = useI18n();
  return (
    <div
      data-testid="rust-cache-section"
      className="px-3 py-2 border-t border-divider flex items-center justify-between gap-2"
    >
      <span className="font-mono text-[11px] text-on-surface-muted tabular-nums whitespace-nowrap">
        {t("rustCache.label", { size: formatBytes(bytes) })}
      </span>
      <Button
        variant="ghost"
        size="sm"
        data-testid="rust-cache-clear"
        onClick={onClear}
        className="h-6 px-2 rounded-full text-[11px] text-on-surface-variant hover:text-primary gap-1"
      >
        <Sparkles className="w-3 h-3" />
        <span>{t("rustCache.clear")}</span>
      </Button>
    </div>
  );
}
