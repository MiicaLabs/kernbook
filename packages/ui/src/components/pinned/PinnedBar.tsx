import { useState } from "react";
import { ChevronDown, ChevronRight, CornerDownRight, Play, RotateCw, Square } from "lucide-react";
import { useTransport } from "../../context/transport-context";
import { useI18n, type TranslationKey } from "../../i18n";
import type { PinMode } from "../../ports";
import { Badge } from "../../primitives/badge";
import { Button } from "../../primitives/button";
import { isPort, type TaskSnapshot } from "../../stores/pinnedStore";
import { LANGUAGE_META, type CellLanguage } from "../CodeCell";

export interface PinnedBarItem {
  cellId: string;
  pin: PinMode;
  language?: CellLanguage;
  /** First line of the cell, as a preview. */
  preview: string;
  /** Outcome of the last run, for example "Ran in 120 ms". */
  lastRun?: string;
}

const STATUS: Record<string, { label: TranslationKey; className: string }> = {
  stopped: { label: "pinned.stopped", className: "bg-surface-inset text-on-surface-variant" },
  building: { label: "pinned.building", className: "bg-amber-container text-on-amber-container" },
  starting: { label: "pinned.starting", className: "bg-amber-container text-on-amber-container" },
  running: { label: "pinned.running", className: "bg-primary-container text-on-primary-container" },
  stopping: { label: "pinned.stopping", className: "bg-amber-container text-on-amber-container" },
  failed: { label: "pinned.failed", className: "bg-error-container text-on-error-container" },
};

const ICON_BUTTON = "h-6 gap-1 px-2 text-[11px] text-on-surface-variant hover:text-on-surface disabled:opacity-40";

function BackgroundItem({
  item,
  task,
  onStart,
  onStop,
  onRestart,
}: {
  item: PinnedBarItem;
  task: TaskSnapshot;
  onStart: (cellId: string) => void;
  onStop: (cellId: string) => void;
  onRestart: (cellId: string) => void;
}) {
  const transport = useTransport();
  const { t } = useI18n();
  const [logsOpen, setLogsOpen] = useState(false);
  const status = STATUS[task.state.state];
  const active = ["building", "starting", "running"].includes(task.state.state);
  const idle = task.state.state === "stopped" || task.state.state === "failed";
  // Only a port the task itself reported; the URL is built here and never taken from log text.
  const port = task.state.state === "running" ? task.ports.find(isPort) : undefined;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span
          role="status"
          data-testid="pinned-status"
          title={task.state.state === "failed" ? task.state.message : undefined}
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${status.className}`}
        >
          {t(status.label)}
        </span>
        <Button variant="ghost" size="xs" disabled={!idle} data-testid="pinned-start" onClick={() => onStart(item.cellId)} className={ICON_BUTTON}>
          <Play />
          <span>{t("pinned.start")}</span>
        </Button>
        <Button variant="ghost" size="xs" disabled={!active} data-testid="pinned-stop" onClick={() => onStop(item.cellId)} className={ICON_BUTTON}>
          <Square />
          <span>{t("pinned.stop")}</span>
        </Button>
        <Button
          variant="ghost"
          size="xs"
          disabled={!active && !idle}
          data-testid="pinned-restart"
          onClick={() => onRestart(item.cellId)}
          className={ICON_BUTTON}
        >
          <RotateCw />
          <span>{t("pinned.restart")}</span>
        </Button>
        {port !== undefined && (
          <Badge
            variant="outline"
            render={<button type="button" />}
            data-testid="pinned-port"
            data-url={`http://127.0.0.1:${port}`}
            onClick={() => void transport.openExternalUrl(`http://127.0.0.1:${port}`)}
            className="cursor-pointer font-mono text-[11px] text-on-surface"
          >
            localhost:{port}
          </Badge>
        )}
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={logsOpen}
          onClick={() => setLogsOpen(!logsOpen)}
          className="h-6 gap-1 px-1 text-[11px] text-on-surface-muted hover:text-on-surface"
        >
          {logsOpen ? <ChevronDown /> : <ChevronRight />}
          <span>{t("pinned.logs")}</span>
        </Button>
      </div>
      {logsOpen && (
        <pre
          data-testid="pinned-logs"
          tabIndex={0}
          aria-label={t("pinned.logsOf", { preview: item.preview })}
          className="max-h-40 overflow-auto whitespace-pre-wrap break-words bg-surface-inset px-2 py-1 font-mono text-[11px] text-on-surface select-text"
        >
          {task.logs.length === 0 ? t("pinned.noOutput") : task.logs.map((l) => l.text).join("\n")}
        </pre>
      )}
    </div>
  );
}

/** Bottom bar listing the pinned cells of a notebook; hidden while nothing is pinned. */
export function PinnedBar({
  items,
  tasks,
  onRun,
  onJump,
  onStart,
  onStop,
  onRestart,
}: {
  items: PinnedBarItem[];
  /** Task snapshots by cell id; a cell without one counts as stopped. */
  tasks: Record<string, TaskSnapshot>;
  onRun: (cellId: string) => void;
  onJump: (cellId: string) => void;
  onStart: (cellId: string) => void;
  onStop: (cellId: string) => void;
  onRestart: (cellId: string) => void;
}) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <section aria-label={t("pinned.ariaLabel")} data-testid="pinned-bar" className="flex max-h-[40vh] flex-col gap-2 overflow-auto border-t border-divider bg-surface-panel px-4 py-2">
      {items.map((item) => (
        <div key={item.cellId} data-testid="pinned-item" data-mode={item.pin} className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            {item.language && (
              <span
                data-testid="pinned-language"
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${LANGUAGE_META[item.language].pillClass}`}
              >
                {LANGUAGE_META[item.language].label}
              </span>
            )}
            <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-on-surface" title={item.preview}>
              {item.preview || t("pinned.emptyCell")}
            </code>
            {item.pin === "shortcut" && (
              <>
                {item.lastRun && <span className="text-[11px] text-on-surface-muted tabular-nums">{item.lastRun}</span>}
                <Button variant="ghost" size="xs" data-testid="pinned-run" onClick={() => onRun(item.cellId)} className={ICON_BUTTON}>
                  <Play />
                  <span>{t("pinned.run")}</span>
                </Button>
              </>
            )}
            <Button variant="ghost" size="xs" data-testid="pinned-jump" onClick={() => onJump(item.cellId)} className={ICON_BUTTON}>
              <CornerDownRight />
              <span>{t("pinned.jump")}</span>
            </Button>
          </div>
          {item.pin === "background" && (
            <BackgroundItem
              item={item}
              task={tasks[item.cellId] ?? { state: { state: "stopped" }, ports: [], logs: [] }}
              onStart={onStart}
              onStop={onStop}
              onRestart={onRestart}
            />
          )}
        </div>
      ))}
    </section>
  );
}
