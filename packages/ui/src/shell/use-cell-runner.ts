import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { cellsToRun, type RunScope } from "../lib/run-scope";
import type { NotebookDocument } from "../ports";

/** Run All walks the code cells in order through the runners the cells registered. */
export function useCellRunner(doc: NotebookDocument | null, activeCellId: string) {
  const transport = useTransport();
  const { t } = useI18n();
  const runners = useRef(new Map<string, () => Promise<boolean>>());
  const cancelRun = useRef(false);
  const [runningAll, setRunningAll] = useState(false);
  const [lastRun, setLastRun] = useState<{ at: Date; ok: boolean } | null>(null);

  const registerRun = useCallback((id: string, run: (() => Promise<boolean>) | null) => {
    if (run) runners.current.set(id, run);
    else runners.current.delete(id);
  }, []);

  const interrupt = useCallback(() => {
    cancelRun.current = true;
    transport.interruptKernel().then(
      () => toast.info(t("app.interruptSent")),
      (err) => toast.error(String(err)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unchanged from the shell
  }, [transport]);

  const runAll = async (scope: RunScope = "all") => {
    if (!doc || runningAll) return;
    cancelRun.current = false;
    setRunningAll(true);
    for (const cell of cellsToRun(doc.cells, activeCellId, scope)) {
      if (cancelRun.current) break;
      if (cell.kind !== "code") continue;
      // Stops at the first cell that fails or has no runner.
      if (!(await runners.current.get(cell.id)?.())) break;
    }
    setRunningAll(false);
  };

  return { registerRun, interrupt, runAll, runningAll, lastRun, setLastRun };
}

export type CellRunner = ReturnType<typeof useCellRunner>;
