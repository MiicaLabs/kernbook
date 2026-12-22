import { ChevronRight, RotateCw } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import type { EcosystemStatus, PackageEcosystem } from "../../ports";
import { Button } from "../../kit";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../primitives/collapsible";

/** The error of a failed install, its installer log and the Retry button. */
export function FailureDetails({
  ecosystem,
  status,
  onRetry,
}: {
  ecosystem: PackageEcosystem;
  status: EcosystemStatus;
  onRetry: (ecosystem: PackageEcosystem) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div data-testid={`package-failure-${ecosystem}`} className="flex flex-col gap-1.5 rounded-md bg-error-container/50 px-2.5 py-2">
      <p className="break-words type-label text-on-error-container">{status.message}</p>
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="-ml-1 flex flex-wrap items-center gap-x-1">
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onRetry(ecosystem)}
            data-testid={`package-retry-${ecosystem}`}
            className="h-6 gap-1 px-1.5 type-caption font-medium text-on-error-container"
          >
            <RotateCw aria-hidden className="size-3" />
            {t("packages.retry")}
          </Button>
          <CollapsibleTrigger
            render={<Button variant="ghost" size="xs" className="h-6 gap-1 px-1.5 type-caption font-normal text-on-error-container" />}
            data-testid={`package-log-toggle-${ecosystem}`}
          >
            <ChevronRight aria-hidden className={cn("size-3 transition-transform", open && "rotate-90")} />
            {open ? t("packages.hideLog") : t("packages.showLog")}
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <pre
            data-testid={`package-log-${ecosystem}`}
            className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-card p-2 font-mono type-caption text-on-surface-variant"
          >
            {status.log.length > 0 ? status.log.join("\n") : t("packages.noLog")}
          </pre>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
