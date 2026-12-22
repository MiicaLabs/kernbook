import { RotateCcw } from "lucide-react";
import { useI18n } from "../../i18n";
import { Button } from "../../kit";
import { Alert, AlertDescription } from "../../primitives/alert";

/** Says the running kernel predates the latest secret change, with a Restart button. */
export function StaleKernelAlert({
  restarting,
  onRestartKernel,
}: {
  /** A restart is in flight; kept by the shell so hiding the alert does not lose it. */
  restarting: boolean;
  onRestartKernel: () => Promise<unknown>;
}) {
  const { t } = useI18n();

  return (
    <Alert role="status" className="flex items-center justify-between gap-3 rounded-card border-divider bg-amber-container px-3 py-2">
      <AlertDescription className="type-body text-on-amber-container">{t("secrets.stale")}</AlertDescription>
      <Button size="pill-sm" disabled={restarting} onClick={() => void onRestartKernel()} className="shrink-0 hover:opacity-90">
        <RotateCcw className="w-3.5 h-3.5" />
        <span>{restarting ? t("secrets.restarting") : t("secrets.restart")}</span>
      </Button>
    </Alert>
  );
}
