import { AlertCircle, Check } from "lucide-react";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import type { EcosystemStatus, PackageEcosystem } from "../../ports";
import { Spinner } from "../../primitives/spinner";

/** How an ecosystem's install stands, said quietly: nothing while idle, a spinner, a check or an alert. */
export function InstallStatus({ ecosystem, status }: { ecosystem: PackageEcosystem; status: EcosystemStatus }) {
  const { t } = useI18n();
  const testId = `package-status-${ecosystem}`;
  // Rust crates are built by the kernel when a cell runs: there is no install to report.
  if (ecosystem === "rust" || status.state === "idle") return <span data-testid={testId} data-state="idle" />;
  const look = {
    installing: { icon: <Spinner className="size-3" aria-hidden />, tone: "text-on-surface-variant" },
    ready: { icon: <Check className="size-3" aria-hidden />, tone: "text-emerald" },
    error: { icon: <AlertCircle className="size-3" aria-hidden />, tone: "text-error" },
  }[status.state];
  return (
    <span data-testid={testId} data-state={status.state} className={cn("inline-flex items-center gap-1 whitespace-nowrap type-caption", look.tone)}>
      {look.icon}
      {t(`packages.state.${status.state}`)}
    </span>
  );
}
