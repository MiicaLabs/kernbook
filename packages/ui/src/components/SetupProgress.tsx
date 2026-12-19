import { Check, Circle, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n, type TranslationKey } from "../i18n";
import { percentOf, SETUP_STEPS, type SetupRun, type StepState } from "../hooks/use-auto-configure";
import { Button } from "../primitives/button";
import { Progress, ProgressIndicator, ProgressTrack } from "../primitives/progress";

// How close to the bottom the log counts as followed.
const FOLLOW_SLACK_PX = 24;

/** `m:ss`, from a number of milliseconds. */
export const clock = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/** Time since `startedAt`, ticking each second while the run lasts and frozen at `endedAt` after. */
function useElapsed(startedAt: number | null, endedAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null || endedAt !== null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt, endedAt]);
  return startedAt === null ? 0 : (endedAt ?? now) - startedAt;
}

const STATE_LABEL = {
  pending: "setup.waiting",
  running: "setup.inProgress",
  ok: "setup.done",
  failed: "setup.stopped",
} as const satisfies Record<StepState, TranslationKey>;

function StepIcon({ state }: { state: StepState }) {
  const base = "mt-0.5 size-4 shrink-0";
  if (state === "ok") return <Check aria-hidden className={`${base} text-emerald`} />;
  if (state === "failed") return <X aria-hidden className={`${base} text-error`} />;
  if (state === "running") return <Loader2 aria-hidden className={`${base} text-primary motion-safe:animate-spin`} />;
  return <Circle aria-hidden className={`${base} text-on-surface-muted`} />;
}

/** Whether the drawer of `owner` has something to show: a step of the run is the item's, and unfinished work or a stop remains. */
export const showsDrawer = (run: SetupRun, owner: string) => {
  const mine = run.steps.filter((s) => s.owner === owner);
  return mine.length > 0 && (run.running || (run.outcome !== "ok" && mine.some((s) => s.state !== "ok")));
};

/**
 * The drawer under one Doctor row: only the steps, log and time of that item. Each step shows its own state;
 * the percentage belongs to the download in progress and appears only when its size is known. Other work
 * (installing, building) has a bar that slides with no number. The log follows the newest line until the
 * reader scrolls up.
 */
export function SetupProgress({ run, owner, onCancel }: { run: SetupRun; owner: string; onCancel: () => void }) {
  const { t } = useI18n();
  const [logOpen, setLogOpen] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  const steps = run.steps.filter((s) => s.owner === owner);
  const ids = new Set(steps.map((s) => s.id));
  const lines = run.logs.filter((l) => ids.has(l.step));
  const started = steps.flatMap((s) => (s.startedAt === null ? [] : [s.startedAt]));
  const working = steps.some((s) => s.state === "running");
  const lastEnd = Math.max(0, ...steps.flatMap((s) => (s.endedAt === null ? [] : [s.endedAt])));
  const elapsed = useElapsed(started.length ? Math.min(...started) : null, working ? null : lastEnd || null);

  useEffect(() => {
    const el = log.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [lines.length, logOpen]);

  const cancelled = run.outcome === "cancelled";
  const latest = (id: string) => [...lines].reverse().find((l) => l.step === id && l.text.trim())?.text.trim();
  const doneCount = steps.filter((s) => s.state === "ok").length;
  const stopped = steps.some((s) => s.state === "failed");
  const title = working
    ? t("setup.step", { current: doneCount + 1, total: steps.length })
    : stopped
      ? cancelled
        ? t("setup.cancelled")
        : t("setup.stoppedOnError")
      : run.running
        ? doneCount === steps.length
          ? t("setup.done")
          : t("setup.queued")
        : t("setup.notStarted");

  return (
    <div
      role="group"
      aria-label={t("setup.ariaLabel")}
      className="mt-3 w-full flex flex-col gap-3 rounded-xl border border-divider bg-surface-inset p-3"
    >
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-on-surface">{title}</span>
        <span className="flex items-center gap-3 text-on-surface-muted tabular-nums">
          {started.length > 0 && <time aria-label={t("setup.elapsed")}>{clock(elapsed)}</time>}
          {working && (
            <Button
              variant="outline"
              onClick={onCancel}
              className="h-6 rounded-full bg-surface-card border-divider px-2.5 text-[11px]"
            >
              {t("setup.cancel")}
            </Button>
          )}
        </span>
      </div>

      <ol className="flex flex-col gap-2.5">
        {steps.map((step) => {
          const active = step.state === "running";
          const percent = active && run.progress?.step === step.id ? percentOf(run.progress) : null;
          const detail = (active || (step.state === "failed" && !cancelled)) && latest(step.id);
          const idle = step.state === "pending" && !run.running;
          return (
            <li key={step.id} aria-current={active ? "step" : undefined} className="flex flex-col gap-1.5">
              <div className="flex items-start gap-2 text-xs">
                <StepIcon state={step.state} />
                <span className={active ? "font-medium text-on-surface" : "text-on-surface-variant"}>
                  {(SETUP_STEPS[step.id] ? t(SETUP_STEPS[step.id].label) : step.id)}
                </span>
                <span className="ml-auto tabular-nums text-on-surface-muted">
                  {percent !== null
                    ? t("setup.downloading", { percent })
                    : step.state === "failed" && cancelled
                      ? t("setup.cancelled")
                      : idle
                        ? t("setup.skipped")
                        : t(STATE_LABEL[step.state])}
                </span>
              </div>
              {active && (
                <Progress
                  value={percent}
                  aria-label={t("setup.stepProgress", { label: (SETUP_STEPS[step.id] ? t(SETUP_STEPS[step.id].label) : step.id) })}
                  className="gap-0 pl-6"
                >
                  <ProgressTrack className="h-1 bg-divider">
                    <ProgressIndicator
                      className={percent === null ? "setup-progress-bar w-1/3 transition-none" : undefined}
                    />
                  </ProgressTrack>
                </Progress>
              )}
              {detail && (
                <p className="truncate pl-6 font-mono text-[11px] text-on-surface-muted" title={detail}>
                  {detail}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      {lines.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={logOpen}
            onClick={() => setLogOpen((open) => !open)}
            className="h-5 w-fit px-1 text-[11px] text-on-surface-muted"
          >
            {logOpen ? t("setup.hideLog") : t("setup.showLog")}
          </Button>
          {logOpen && (
            <div
              ref={log}
              role="log"
              aria-label={t("setup.log")}
              onScroll={(e) => {
                const el = e.currentTarget;
                following.current = el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_SLACK_PX;
              }}
              className="max-h-36 overflow-auto rounded-lg border border-divider bg-surface-card px-3 py-2 font-mono text-[11px] leading-[18px] text-on-surface-variant"
            >
              {lines.map((line, i) => (
                <div key={i} className={line.stream === "stderr" ? "text-on-surface-muted" : undefined}>
                  {line.text}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
