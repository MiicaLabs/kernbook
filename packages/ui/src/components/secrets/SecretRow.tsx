import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "../../i18n";
import type { SecretMeta } from "../../ports";
import { Button } from "../../kit";
import { lastUsedLabel } from "./secrets";

/** One stored secret: its name, masked or revealed value, last use, and its actions. */
export function SecretRow({
  secret,
  value,
  revealing,
  onToggleReveal,
  onDelete,
}: {
  secret: SecretMeta;
  /** The revealed value, while shown. */
  value: string | undefined;
  revealing: boolean;
  onToggleReveal: () => void;
  onDelete: () => void;
}) {
  const { t, locale } = useI18n();
  return (
    <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
      <div className="flex items-center gap-2 flex-wrap min-w-0">
        <span className="font-mono type-label font-medium text-on-surface">{secret.key}</span>
        <span className="px-2 py-0.5 rounded-full bg-surface-inset border border-divider font-mono type-caption text-on-surface-variant break-all">
          {value ?? secret.masked_hint}
        </span>
        <span
          className="type-caption text-on-surface-muted"
          title={secret.last_used === null ? undefined : new Date(secret.last_used * 1000).toLocaleString()}
        >
          {lastUsedLabel(secret.last_used, locale, t)}
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <Button variant="surface-inset" size="pill-sm" disabled={revealing} onClick={onToggleReveal}>
          {value !== undefined ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>{revealing ? t("secrets.authenticating") : value !== undefined ? t("secrets.hide") : t("secrets.reveal")}</span>
        </Button>
        <Button
          variant="surface-inset"
          size="pill-sm"
          onClick={() => {
            void navigator.clipboard.writeText(`std::env::var("${secret.key}")?`);
            toast.success(t("secrets.copiedRef"));
          }}
        >
          {t("secrets.copyRef")}
        </Button>
        <Button variant="ghost" size="pill-sm" onClick={onDelete} className="text-on-surface-muted hover:text-on-error-container">
          {t("secrets.delete")}
        </Button>
      </div>
    </div>
  );
}
