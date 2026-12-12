import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import type { DoctorCheck } from "../ports";
import { pendingFixSteps, SETUP_STEPS, type StepState, type useAutoConfigure } from "../hooks/use-auto-configure";
import { Button } from "../primitives/button";

const STEP_MARK: Record<StepState, string> = {
  pending: "text-on-surface-muted",
  running: "text-primary",
  ok: "text-emerald",
  failed: "text-error",
};
const STEP_GLYPH: Record<StepState, string> = { pending: "○", running: "◐", ok: "✓", failed: "✕" };
const OUTCOME_LABEL = { ok: "Done", failed: "Stopped on an error", cancelled: "Cancelled" };

export function DoctorView({
  checks,
  loading,
  onRerun,
  setup,
}: {
  checks: DoctorCheck[];
  loading: boolean;
  onRerun: () => void;
  setup: ReturnType<typeof useAutoConfigure>;
}) {
  const transport = useTransport();
  const { run, start, cancel } = setup;
  const logEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onRerun();
  }, [onRerun]);
  useEffect(() => logEnd.current?.scrollIntoView({ block: "end" }), [run.logs.length]);

  const fixable = pendingFixSteps(checks);

  const passed = checks.filter((c) => c.severity === "ok").length;
  const hasErrors = checks.some((c) => c.severity === "error");
  const pill = hasErrors
    ? ["bg-error-container text-on-error-container", "bg-error"]
    : passed < checks.length
      ? ["bg-amber-container text-on-amber-container", "bg-amber"]
      : ["bg-emerald-container text-on-emerald-container", "bg-emerald"];

  return (
    <div className="mx-auto flex flex-col gap-4" style={{ maxWidth: 920 }}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface">
            Environment Doctor
          </h1>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium tabular-nums ${pill[0]}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${pill[1]}`} />
            <span>
              {passed} / {checks.length} Checks Passed
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() =>
              transport.exportRedactedDoctorReport().then(
                (path) => path && toast.success(`Report written to ${path}`),
                (err) => toast.error(String(err)),
              )
            }
            className="h-8 rounded-full bg-surface-panel border-divider text-xs"
          >
            Export Redacted Report
          </Button>
          {fixable.length > 0 && (
            <Button
              disabled={run.running}
              onClick={() => void start(fixable)}
              className="h-8 rounded-full bg-primary text-on-primary text-xs"
            >
              Auto-Configure
            </Button>
          )}
          <Button
            variant="outline"
            disabled={loading || run.running}
            onClick={onRerun}
            className="h-8 rounded-full bg-surface-panel border-divider text-xs"
          >
            {loading ? "Checking…" : "Re-run Checks"}
          </Button>
        </div>
      </div>

      {run.steps.length > 0 && (
        <section className="rounded-[14px] bg-surface-card border border-divider cell-elevation overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap border-b border-divider">
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {run.steps.map((step) => (
                <li key={step.id} className="flex items-center gap-1.5 text-xs text-on-surface">
                  <span className={STEP_MARK[step.state]}>{STEP_GLYPH[step.state]}</span>
                  <span>{SETUP_STEPS[step.id]}</span>
                </li>
              ))}
            </ul>
            {run.running ? (
              <Button
                variant="outline"
                onClick={cancel}
                className="h-7 rounded-full bg-surface-panel border-divider text-xs"
              >
                Cancel
              </Button>
            ) : (
              run.outcome && (
                <span className="text-xs text-on-surface-muted">{OUTCOME_LABEL[run.outcome]}</span>
              )
            )}
          </div>
          <pre className="max-h-56 overflow-auto bg-surface-inset px-4 py-3 font-mono text-[11px] leading-[18px] text-on-surface-variant">
            {run.logs.map((line, i) => (
              <div key={i} className={line.stream === "stderr" ? "text-on-surface-muted" : undefined}>
                {line.text}
              </div>
            ))}
            <div ref={logEnd} />
          </pre>
        </section>
      )}

      <section className="rounded-[14px] bg-surface-card border border-divider cell-elevation divide-y divide-divider overflow-hidden">
        {checks.map((check) => (
          <div
            key={check.id}
            className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
          >
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-mono text-xs font-medium text-on-surface">
                {check.title}
              </span>
              <span className="font-mono text-[11px] text-on-surface-muted truncate">
                {check.detail}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                  check.severity === "ok"
                    ? "bg-emerald-container text-on-emerald-container"
                    : check.severity === "warning"
                      ? "bg-amber-container text-on-amber-container"
                      : "bg-error-container text-on-error-container"
                }`}
              >
                {check.badge}
              </span>

              {check.severity !== "ok" && check.fix_steps && check.fix_steps.length > 0 && (
                <Button
                  variant="outline"
                  disabled={run.running}
                  onClick={() => void start(check.fix_steps ?? [])}
                  className="h-6 rounded-full bg-surface-panel border-divider text-[11px] px-2.5"
                >
                  Fix
                </Button>
              )}

              {check.remediation_cmd && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    void navigator.clipboard.writeText(check.remediation_cmd ?? "");
                    toast.success(`Copied: ${check.remediation_cmd}`);
                  }}
                  className="h-auto rounded-full border-divider bg-surface-inset px-2.5 py-0.5 font-mono text-[11px] font-normal text-on-surface hover:border-outline hover:bg-surface-inset"
                >
                  {check.remediation_cmd}
                </Button>
              )}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
