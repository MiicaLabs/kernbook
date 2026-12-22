import { toast } from "sonner";
import { StatusBar } from "../components/StatusBar";
import { useI18n } from "../i18n";
import type { NotebookDocument, RuntimeStatusSummary } from "../ports";

/** The status bar wired to the shell: the kernel, the last run, and shortcuts to the variables and the task logs. */
export function ShellStatusBar({
  notebook,
  status,
  doc,
  onChangeKernel,
  lastRun,
  onShowVariables,
}: {
  notebook: boolean;
  status: RuntimeStatusSummary | null;
  doc: NotebookDocument | null;
  onChangeKernel: (name: string) => void;
  lastRun: { at: Date; ok: boolean } | null;
  onShowVariables: () => void;
}) {
  const { t } = useI18n();
  return (
    <StatusBar
      notebook={notebook}
      activeKernel={status?.active_kernel || null}
      kernelReady={!!status?.kernel_ready}
      defaultKernel={doc?.default_kernel ?? "rust"}
      onChangeKernel={onChangeKernel}
      lastRun={lastRun}
      onShowVariables={onShowVariables}
      onShowLogs={() => {
        const bar = document.querySelector('[data-testid="pinned-bar"]');
        if (bar) bar.scrollIntoView({ block: "end", behavior: "smooth" });
        else toast.info(t("status.noTasks"));
      }}
    />
  );
}
