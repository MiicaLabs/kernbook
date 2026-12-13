import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { LANGUAGE_NAMES, type LanguageId } from "../lib/language-status";
import type { DoctorCheck } from "../ports";
import { pendingFixSteps, SETUP_STEPS, type StepState, type useAutoConfigure } from "../hooks/use-auto-configure";
import { Copy, Terminal } from "lucide-react";
import { Button } from "../primitives/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "../primitives/popover";

const STEP_MARK: Record<StepState, string> = {
  pending: "text-on-surface-muted",
  running: "text-primary",
  ok: "text-emerald",
  failed: "text-error",
};
const STEP_GLYPH: Record<StepState, string> = { pending: "○", running: "◐", ok: "✓", failed: "✕" };
const OUTCOME_LABEL = { ok: "Done", failed: "Stopped on an error", cancelled: "Cancelled" };
const GROUP_ORDER: LanguageId[] = ["python", "rust"];

/** The checks of each language, in a fixed language order, then those that belong to none. */
function groupChecks(checks: DoctorCheck[]) {
  const groups = GROUP_ORDER.map((language) => ({
    language: language as LanguageId | null,
    checks: checks.filter((c) => c.language === language),
  }));
  groups.push({ language: null, checks: checks.filter((c) => !c.language || !GROUP_ORDER.includes(c.language)) });
  return groups.filter((g) => g.checks.length > 0);
}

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

  return (
    <div className="mx-auto flex flex-col gap-4" style={{ maxWidth: 920 }}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface">
            Environment Doctor
          </h1>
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
            {run.language && (
              <h2 className="text-xs font-medium text-on-surface">Configuring {LANGUAGE_NAMES[run.language]}</h2>
            )}
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {run.steps.map((step) => (
                <li key={step.id} className="flex items-center gap-1.5 text-xs text-on-surface">
                  <span className={STEP_MARK[step.state]}>{STEP_GLYPH[step.state]}</span>
                  <span>{SETUP_STEPS[step.id]?.label}</span>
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

      {groupChecks(checks).map(({ language, checks: group }) => {
        const steps = language ? pendingFixSteps(checks, language) : [];
        return (
          <section
            key={language ?? "other"}
            aria-label={language ? LANGUAGE_NAMES[language] : "Other checks"}
            className="rounded-[14px] bg-surface-card border border-divider cell-elevation divide-y divide-divider overflow-hidden"
          >
            {language && (
              <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-surface-panel">
                <h2 className="text-[13px] font-semibold text-on-surface">{LANGUAGE_NAMES[language]}</h2>
                {steps.length > 0 && (
                  <Button
                    size="sm"
                    disabled={run.running}
                    aria-label={`Configure ${LANGUAGE_NAMES[language]}`}
                    onClick={() => void start(steps)}
                    className="h-6 rounded-full px-3 text-[11px]"
                  >
                    Configure
                  </Button>
                )}
              </div>
            )}
            {group.map((check) => (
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
                      aria-label={`Configure ${check.title}`}
                      onClick={() => void start(check.fix_steps ?? [])}
                      className="h-6 rounded-full bg-surface-panel border-divider text-[11px] px-2.5"
                    >
                      Configure
                    </Button>
                  )}

                  {check.remediation_cmd && (
                    <Popover>
                      <PopoverTrigger
                        render={
                          <Button
                            variant="outline"
                            size="xs"
                            className="h-6 gap-1 rounded-full border-divider bg-surface-panel px-2.5 text-[11px]"
                          />
                        }
                      >
                        <Terminal className="size-3" />
                        Manual fix
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-[420px]">
                        <PopoverHeader>
                          <PopoverTitle>Fix it yourself</PopoverTitle>
                          <PopoverDescription>Paste this command in Terminal, then re-run the checks.</PopoverDescription>
                        </PopoverHeader>
                        <div className="flex items-start gap-2 rounded-lg border border-divider bg-surface-inset p-2">
                          <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-on-surface select-text">
                            {check.remediation_cmd}
                          </code>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Copy command"
                            onClick={() => {
                              void navigator.clipboard.writeText(check.remediation_cmd ?? "");
                              toast.success("Command copied");
                            }}
                          >
                            <Copy className="size-3.5" />
                          </Button>
                        </div>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
