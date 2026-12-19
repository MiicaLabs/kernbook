import { ChevronDown, Copy, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { SetupRun } from "../../hooks/use-auto-configure";
import { useI18n, type TranslationKey } from "../../i18n";
import { LANGUAGE_NAMES, type LanguageId, type LanguageState, type LanguageStatus } from "../../lib/language-status";
import { cn } from "../../lib/utils";
import type { DoctorCheck } from "../../ports";
import { Button } from "../../primitives/button";
import { LanguageGlyph } from "../LanguageGlyph";
import { SCENE_CELLS } from "./PolyglotScene";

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
/** The language each scene cell belongs to, so the rows keep the scene's order, logos and kernels. */
const ROW_LANGUAGE: Record<string, LanguageId> = { rust: "rust", python: "python", sql: "sql", ts: "typescript", go: "go" };
// Deno and Go have Doctor guidance only; these checks must all pass for their cells to run.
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
 * Step 3: the five runtimes, checked live on this machine. Rust and Python set up in place through Auto-Configure,
 * with their log one click away; Deno and Go offer their install command. Nothing here blocks moving on.
 */
export function RuntimeChecklist({
  statuses,
  checks,
  checking,
  setupRun,
  onCheck,
  onSetUp,
  onOpenDoctor,
}: {
  statuses: LanguageStatus[];
  checks: DoctorCheck[];
  checking: boolean;
  setupRun: SetupRun;
  onCheck: () => void;
  onSetUp: (id: LanguageId) => void;
  onOpenDoctor: () => void;
}) {
  const { t } = useI18n();
  const [logOpen, setLogOpen] = useState(false);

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

  return (
    <ul className="m-auto flex w-full max-w-[460px] flex-col gap-2">
      {SCENE_CELLS.map((cell) => {
        const id = ROW_LANGUAGE[cell.language];
        const guided = GUIDED_CHECKS[id];
        const state: LanguageState = guided
          ? guidedState(guided, checks, checking)
          : (statuses.find((s) => s.id === id)?.state ?? "ready");
        const ownRun = setupRun.language === id;
        const failed = ownRun && !setupRun.running && (setupRun.outcome === "failed" || setupRun.outcome === "cancelled");
        const install = guided && checks.find((c) => guided.includes(c.id) && c.severity !== "ok")?.remediation_cmd;
        return (
          <li key={cell.language} className="rounded-2xl border border-divider bg-surface-card px-4 py-3">
            <div className="flex items-center gap-3">
              <LanguageGlyph language={cell.language} size={18} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-on-surface">{LANGUAGE_NAMES[id]}</p>
                <p className="font-mono text-[11px] text-on-surface-muted">{cell.kernel}</p>
              </div>
              <span className="inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full bg-surface-inset px-2.5 text-xs font-medium text-on-surface-variant">
                {state === "checking" || state === "configuring" ? (
                  <Loader2 aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
                ) : (
                  <span className={cn("size-1.5 rounded-full", DOT[state])} />
                )}
                {t(LABEL[state])}
              </span>
              {state === "missing" && !guided && (
                <Button size="sm" onClick={() => onSetUp(id)} className="h-7 rounded-full px-3 text-xs">
                  {t("onboarding.runtimes.autoConfigure")}
                </Button>
              )}
              {state === "missing" && install && (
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
  );
}
