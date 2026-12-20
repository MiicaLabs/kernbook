import { ChevronDown, Copy, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { languageItems, type SetupRun } from "../../hooks/use-auto-configure";
import { useI18n, type TranslationKey } from "../../i18n";
import { LANGUAGE_NAMES, type LanguageId, type LanguageState, type LanguageStatus } from "../../lib/language-status";
import { cn } from "../../lib/utils";
import type { DoctorCheck } from "../../ports";
import { Button } from "../../primitives/button";
import { LanguageGlyph } from "../LanguageGlyph";
import { EASE, gsap, reducedMotion, useGSAP } from "./motion";
import { RUNTIMES } from "./runtimes";

const LABEL = {
  ready: "onboarding.state.ready",
  missing: "onboarding.state.missing",
  checking: "onboarding.state.checking",
  configuring: "onboarding.state.configuring",
} as const satisfies Record<LanguageState, TranslationKey>;
const DOT: Record<LanguageState, string> = {
  ready: "bg-emerald",
  missing: "bg-amber",
  checking: "bg-on-surface-muted",
  configuring: "bg-primary",
};
/** The language each scene cell belongs to, so the rows keep the scene's order and logos. */
const ROW_LANGUAGE: Record<string, LanguageId> = { rust: "rust", python: "python", sql: "sql", ts: "typescript", go: "go" };
// Deno and Go are not in the language statuses; these Doctor checks must all pass for their cells to run.
const GUIDED_CHECKS: Partial<Record<LanguageId, string[]>> = {
  typescript: ["deno_runtime"],
  go: ["go_toolchain", "gonb_kernel"],
};

function guidedState(ids: string[], checks: DoctorCheck[], checking: boolean): LanguageState {
  const found = ids.map((id) => checks.find((c) => c.id === id));
  if (found.every((c) => c?.severity === "ok")) return "ready";
  return checking && found.some((c) => !c) ? "checking" : "missing";
}

/**
 * Step 3: the five runtimes, checked live on this machine. Each missing one sets up in place through Auto-Configure,
 * with its log one click away; without an installer for this platform, its install command is offered to copy.
 * Nothing here blocks moving on.
 */
export function RuntimeChecklist({
  statuses,
  checks,
  checking,
  setupRun,
  onCheck,
  onSetUp,
  onOpenDoctor,
  className,
  pendingOnly = false,
  title,
}: {
  statuses: LanguageStatus[];
  checks: DoctorCheck[];
  checking: boolean;
  setupRun: SetupRun;
  onCheck: () => void;
  onSetUp: (id: LanguageId) => void;
  onOpenDoctor: () => void;
  /** Overrides the onboarding width, for a host page that lays it out itself. */
  className?: string;
  /** Lists only the runtimes still to set up; a row stays while it configures, and nothing renders once all are ready. */
  pendingOnly?: boolean;
  /** A heading above the rows, shown with them. */
  title?: string;
}) {
  const { t } = useI18n();
  const [logOpen, setLogOpen] = useState(false);
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (reducedMotion()) return;
      gsap.fromTo(".rt-row", { opacity: 0, y: 4 }, { opacity: 1, y: 0, duration: 0.22, ease: EASE, stagger: 0.04, delay: 0.08 });
    },
    { scope },
  );

  // A fresh scan when the step shows, and again when the window comes back from an install elsewhere.
  useEffect(() => {
    onCheck();
    window.addEventListener("focus", onCheck);
    return () => window.removeEventListener("focus", onCheck);
  }, [onCheck]);

  const copy = (command: string) =>
    navigator.clipboard.writeText(command).then(
      () => toast.success(t("common.copied")),
      () => {},
    );

  const rows = RUNTIMES.map((cell) => {
    const id = ROW_LANGUAGE[cell.language];
    const guided = GUIDED_CHECKS[id];
    const ownRun = setupRun.language === id;
    const state: LanguageState =
      ownRun && setupRun.running
        ? "configuring"
        : guided
          ? guidedState(guided, checks, checking)
          : (statuses.find((s) => s.id === id)?.state ?? "ready");
    return { cell, id, ownRun, state };
  });
  const shown = pendingOnly ? rows.filter((row) => row.state !== "ready") : rows;
  if (shown.length === 0) return null;

  return (
    <div ref={scope} className={cn("m-auto flex w-full max-w-[460px] flex-col gap-3", className)}>
      {title && <h2 className="px-1 text-[11px] font-medium tracking-wide text-on-surface-muted uppercase">{title}</h2>}
      <ul className="flex flex-col gap-2">
        {shown.map(({ cell, id, ownRun, state }) => {
          const canConfigure = languageItems(checks, id).length > 0;
          const failed = ownRun && !setupRun.running && (setupRun.outcome === "failed" || setupRun.outcome === "cancelled");
          const install = checks.find((c) => c.language === id && c.severity !== "ok" && c.remediation_cmd)?.remediation_cmd;
          return (
            <li key={cell.language} className="rt-row rounded-2xl border border-divider bg-surface-card px-4 py-3">
              <div className="flex items-center gap-3">
                <LanguageGlyph language={cell.language} size={18} />
                <p className="min-w-0 flex-1 text-[13px] font-medium text-on-surface">{LANGUAGE_NAMES[id]}</p>
                <span className="inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full bg-surface-inset px-2.5 text-xs font-medium text-on-surface-variant">
                  {state === "checking" || state === "configuring" ? (
                    <Loader2 aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <span className={cn("size-1.5 rounded-full", DOT[state])} />
                  )}
                  {t(LABEL[state])}
                </span>
                {state === "missing" && (canConfigure || !install) && id !== "sql" && (
                  <Button size="sm" disabled={setupRun.running} onClick={() => onSetUp(id)} className="h-7 rounded-full px-3 text-xs">
                    {t("onboarding.runtimes.autoConfigure")}
                  </Button>
                )}
                {state === "missing" && !canConfigure && install && (
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label={t("onboarding.runtimes.copyInstall")}
                    title={install}
                    onClick={() => void copy(install)}
                    className="rounded-full"
                  >
                    <Copy aria-hidden />
                  </Button>
                )}
              </div>

              {ownRun && (setupRun.running || failed) && (
                <div className="mt-2 flex flex-col gap-1.5">
                  {failed && (
                    <p role="alert" className="flex flex-wrap items-center gap-x-3 text-xs text-on-error-container">
                      {t(setupRun.outcome === "cancelled" ? "onboarding.runtimes.cancelled" : "onboarding.runtimes.failed", {
                        name: LANGUAGE_NAMES[id],
                      })}
                      <Button variant="link" onClick={onOpenDoctor} className="h-auto p-0 text-xs">
                        {t("onboarding.openDoctor")}
                      </Button>
                    </p>
                  )}
                  {setupRun.logs.length > 0 && (
                    <>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-expanded={logOpen}
                        onClick={() => setLogOpen((open) => !open)}
                        className="w-fit text-on-surface-muted"
                      >
                        <ChevronDown aria-hidden className={cn("transition-transform duration-150", logOpen && "rotate-180")} />
                        {t(logOpen ? "onboarding.runtimes.hideLog" : "onboarding.runtimes.showLog")}
                      </Button>
                      {logOpen && (
                        <pre
                          aria-live="polite"
                          className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded-lg bg-surface-inset px-3 py-2 font-mono text-[11px] text-on-surface-variant"
                        >
                          {setupRun.logs
                            .slice(-40)
                            .map((line) => line.text)
                            .join("\n")}
                        </pre>
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Button
        variant="ghost"
        size="sm"
        disabled={checking}
        onClick={onCheck}
        className="self-center rounded-full text-xs text-on-surface-variant active:scale-[0.97]"
      >
        {checking ? <Loader2 aria-hidden className="animate-spin" /> : <RefreshCw aria-hidden />}
        {t("onboarding.runtimes.recheck")}
      </Button>
    </div>
  );
}
