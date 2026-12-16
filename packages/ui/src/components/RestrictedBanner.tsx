import { ShieldAlert } from "lucide-react";
import { useI18n } from "../i18n";
import { Button } from "../primitives/button";

export function RestrictedBanner({
  folder,
  onInspect,
  onTrust,
}: {
  folder: string;
  onInspect: () => void;
  onTrust: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      role="region"
      aria-label={t("restricted.ariaLabel")}
      className="shrink-0 bg-amber-container border-b border-divider px-4 py-2 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <ShieldAlert className="w-4 h-4 text-on-amber-container shrink-0" />
        <p className="text-[13px] text-on-amber-container truncate">
          {t("restricted.body", { folder })}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Button
          variant="outline"
          size="sm"
          onClick={onInspect}
          className="h-7 rounded-full bg-surface-panel border-divider text-on-surface hover:bg-surface-hover text-[11px]"
        >
          {t("restricted.inspect")}
        </Button>
        <Button
          size="sm"
          onClick={onTrust}
          className="h-7 rounded-full bg-primary text-on-primary hover:opacity-90 text-[11px]"
        >
          {t("restricted.trust")}
        </Button>
      </div>
    </div>
  );
}
