import { Lock } from "lucide-react";
import { useI18n } from "../../i18n";

/** Where secrets live, and that they never reach the notebook files. */
export function SecretsInfo() {
  const { t } = useI18n();
  return (
    <div className="rounded-card bg-surface-inset border border-divider p-3 flex items-start gap-3">
      <span className="w-8 h-8 rounded-full bg-emerald-container text-on-emerald-container inline-flex items-center justify-center shrink-0">
        <Lock className="w-4 h-4" />
      </span>
      <p className="type-body text-on-surface-variant leading-relaxed">
        {t("secrets.infoBefore")}{" "}
        <code className="font-mono type-caption text-on-surface">.md</code> {t("secrets.infoMiddle")}{" "}
        <code className="font-mono type-caption text-on-surface">.ipynb</code> {t("secrets.infoAfter")}
      </p>
    </div>
  );
}
