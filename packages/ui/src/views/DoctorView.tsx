import { useEffect } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { LANGUAGE_NAMES, type LanguageId } from "../lib/language-status";
import type { DoctorCheck } from "../ports";
import type { useAutoConfigure } from "../hooks/use-auto-configure";
import { SetupProgress, showsDrawer } from "../components/SetupProgress";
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

const LINUX_IDS = ["secret_service_status", "linux_linker_status"];

/** Plain-language guidance shown with the Linux checks that need attention. */
const LINUX_ADVICE: Record<string, (check: DoctorCheck) => string | null> = {
  secret_service_status: (c) =>
    c.badge === "unavailable"
      ? "No Secret Service was found, so secrets cannot be stored. Install and start gnome-keyring or kwallet (KWallet's Secret Service support), then re-run the checks. Kernbook never falls back to storing secrets in plaintext."
      : null,
  linux_linker_status: (c) =>
    c.badge === "ld"
      ? "Rust cells link with the default ld. Installing mold or lld makes them start noticeably faster."
      : null,
};

/** A non-blocking card for a Linux environment check; `not_applicable` checks are not shown at all. */
function LinuxCheckCard({ check }: { check: DoctorCheck }) {
  const advice = LINUX_ADVICE[check.id]?.(check);
  return (
    <section
      aria-label={check.title}
      data-testid={`doctor-${check.id}`}
      className="rounded-[14px] bg-surface-card border border-divider cell-elevation px-4 py-3 flex flex-col gap-1.5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-semibold text-on-surface">{check.title}</h2>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
            check.severity === "ok" ? "bg-emerald-container text-on-emerald-container" : "bg-amber-container text-on-amber-container"
          }`}
        >
          {check.badge}
        </span>
      </div>
      <p className="text-[12px] text-on-surface-variant">{check.detail}</p>
      {advice && <p className="text-[12px] text-on-surface">{advice}</p>}
    </section>
  );
}

const GROUP_ORDER: LanguageId[] = ["python", "rust", "typescript", "go"];

/** The checks of each language, in a fixed language order, then those that belong to none. */
function groupChecks(checks: DoctorCheck[]) {
  const groups = GROUP_ORDER.map((language) => ({
    language: language as LanguageId | null,
    checks: checks.filter((c) => c.language === language),
  }));
  groups.push({ language: null, checks: checks.filter((c) => !c.language || !GROUP_ORDER.includes(c.language)) });
  return groups.filter((g) => g.checks.length > 0);
}

const isLinuxCheck = (c: DoctorCheck) => LINUX_IDS.includes(c.id);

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

  useEffect(() => {
    onRerun();
  }, [onRerun]);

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

      {groupChecks(checks.filter((c) => !isLinuxCheck(c))).map(({ language, checks: group }) => (
        <section
          key={language ?? "other"}
          aria-label={language ? LANGUAGE_NAMES[language] : "Other checks"}
          className="rounded-[14px] bg-surface-card border border-divider cell-elevation divide-y divide-divider overflow-hidden"
        >
          {language && (
            <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-surface-panel">
              <h2 className="text-[13px] font-semibold text-on-surface">{LANGUAGE_NAMES[language]}</h2>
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
                <span className="font-mono text-[11px] text-on-surface-muted truncate" title={check.detail}>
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
                  <>
                    {check.requires && (
                      <span id={`${check.id}-requires`} className="text-[11px] text-on-surface-muted">
                        Requires {check.requires}
                      </span>
                    )}
                    <Button
                      variant="outline"
                      disabled={run.running || !!check.requires}
                      aria-label={`Configure ${check.title}`}
                      aria-describedby={check.requires ? `${check.id}-requires` : undefined}
                      onClick={() => void start([{ owner: check.id, steps: check.fix_steps ?? [] }])}
                      className="h-6 rounded-full bg-surface-panel border-divider text-[11px] px-2.5"
                    >
                      Configure
                    </Button>
                  </>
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

              {showsDrawer(run, check.id) && <SetupProgress run={run} owner={check.id} onCancel={cancel} />}
            </div>
          ))}
        </section>
      ))}
      {checks
        .filter((c) => isLinuxCheck(c) && c.badge !== "not_applicable")
        .map((c) => (
          <LinuxCheckCard key={c.id} check={c} />
        ))}
    </div>
  );
}
