import { useEffect } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n, type TranslationKey } from "../i18n";
import { LANGUAGE_NAMES, type LanguageId } from "../lib/language-status";
import type { DoctorCheck } from "../ports";
import { localizeCheck } from "../lib/check-text";
import type { useAutoConfigure } from "../hooks/use-auto-configure";
import { SetupProgress, showsDrawer } from "../components/SetupProgress";
import { CircleCheck, CircleX, Copy, Download, RefreshCw, Stethoscope, Terminal, TriangleAlert, Wrench } from "lucide-react";
import type { CellLanguage } from "../components/CodeCell";
import { LanguageGlyph } from "../components/LanguageGlyph";
import { PAGE_BUTTON, PageHeader } from "../components/RuntimeRow";
import { Badge } from "../primitives/badge";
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
const LINUX_ADVICE: Record<string, (check: DoctorCheck) => TranslationKey | null> = {
  secret_service_status: (c) =>
    c.badge === "unavailable"
      ? "doctor.advice.secretService"
      : null,
  linux_linker_status: (c) =>
    c.badge === "ld"
      ? "doctor.advice.linker"
      : null,
};

/** A non-blocking card for a Linux environment check; `not_applicable` checks are not shown at all. */
function LinuxCheckCard({ check }: { check: DoctorCheck }) {
  const { t } = useI18n();
  const advice = LINUX_ADVICE[check.id]?.(check);
  return (
    <section
      aria-label={check.title}
      data-testid={`doctor-${check.id}`}
      className="flex items-start gap-3 rounded-card border border-divider bg-surface-card px-5 py-4 cell-elevation"
    >
      <SeverityIcon severity={check.severity} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[14px] font-medium text-on-surface">{check.title}</h2>
          <CheckBadge check={check} />
        </div>
        <p className="text-[13px] text-on-surface-muted">{check.detail}</p>
        {advice && <p className="text-[13px] text-on-surface">{t(advice)}</p>}
      </div>
    </section>
  );
}

const SEVERITY = {
  ok: { icon: CircleCheck, className: "text-emerald" },
  warning: { icon: TriangleAlert, className: "text-on-amber-container" },
  error: { icon: CircleX, className: "text-on-error-container" },
} as const;

function SeverityIcon({ severity }: { severity: DoctorCheck["severity"] }) {
  const { icon: Icon, className } = SEVERITY[severity] ?? SEVERITY.warning;
  return <Icon aria-hidden className={`mt-0.5 size-[18px] shrink-0 ${className}`} />;
}

/** The check's own status word: quiet when it passes, tinted when it needs attention. */
function CheckBadge({ check }: { check: DoctorCheck }) {
  const tone =
    check.severity === "ok"
      ? "border-divider bg-surface-inset text-on-surface-variant"
      : check.severity === "warning"
        ? "bg-amber-container text-on-amber-container"
        : "bg-error-container text-on-error-container";
  return <Badge className={`h-auto rounded-full px-2.5 text-[11px] ${tone}`}>{check.badge}</Badge>;
}

const GROUP_GLYPH: Partial<Record<LanguageId, CellLanguage>> = { python: "python", rust: "rust", typescript: "ts", go: "go" };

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
  checks: reported,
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
  const { t, locale } = useI18n();
  const checks = reported.map((c) => localizeCheck(c, locale));
  const { run, start, cancel } = setup;
  const issues = checks.filter((c) => c.severity !== "ok" && c.badge !== "not_applicable").length;

  useEffect(() => {
    onRerun();
  }, [onRerun]);

  return (
    <div className="mx-auto flex flex-col gap-5" style={{ maxWidth: 920 }}>
      <PageHeader
        icon={Stethoscope}
        title={t("doctor.title")}
        subtitle={
          checks.length === 0 ? (
            t("doctor.subtitle")
          ) : issues === 0 ? (
            <span className="text-on-surface-variant">{t("doctor.summaryOk", { count: checks.length })}</span>
          ) : (
            <span className="font-medium text-on-amber-container">{t("doctor.summaryIssues", { issues, count: checks.length })}</span>
          )
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() =>
                transport.exportRedactedDoctorReport().then(
                  (path) => path && toast.success(t("doctor.reportWritten", { path })),
                  (err) => toast.error(String(err)),
                )
              }
              className={PAGE_BUTTON}
            >
              <Download aria-hidden className="size-3.5" />
              {t("doctor.exportReport")}
            </Button>
            <Button variant="outline" disabled={loading || run.running} onClick={onRerun} className={PAGE_BUTTON}>
              <RefreshCw aria-hidden className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading ? t("doctor.checking") : t("doctor.rerun")}
            </Button>
          </>
        }
      />

      {groupChecks(checks.filter((c) => !isLinuxCheck(c))).map(({ language, checks: group }) => (
        <section
          key={language ?? "other"}
          aria-label={language ? LANGUAGE_NAMES[language] : t("doctor.otherChecks")}
          className="divide-y divide-divider overflow-hidden rounded-card border border-divider bg-surface-card cell-elevation"
        >
          <div className="flex items-center gap-3 px-5 py-3.5">
            <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-divider bg-surface-inset text-on-surface-variant">
              {language && GROUP_GLYPH[language] ? <LanguageGlyph language={GROUP_GLYPH[language]!} size={16} /> : <Wrench className="size-4" />}
            </span>
            <h2 className="flex-1 text-[14px] font-semibold text-on-surface">{language ? LANGUAGE_NAMES[language] : t("doctor.otherChecks")}</h2>
            <span className="font-mono text-[12px] tabular-nums text-on-surface-muted">
              {group.filter((c) => c.severity === "ok").length}/{group.length}
            </span>
          </div>
          {group.map((check) => (
            <div key={check.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3.5 pr-5 pl-5">
              <SeverityIcon severity={check.severity} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[13px] font-medium text-on-surface">{check.title}</span>
                <span className="truncate text-[12px] text-on-surface-muted" title={check.detail}>
                  {check.detail}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <CheckBadge check={check} />

                {check.severity !== "ok" && check.fix_steps && check.fix_steps.length > 0 && (
                  <>
                    {check.requires && (
                      <span id={`${check.id}-requires`} className="text-[11px] text-on-surface-muted">
                        {t("doctor.requires", { name: check.requires })}
                      </span>
                    )}
                    <Button
                      variant="outline"
                      disabled={run.running || !!check.requires}
                      aria-label={t("doctor.configureCheck", { title: check.title })}
                      aria-describedby={check.requires ? `${check.id}-requires` : undefined}
                      onClick={() => void start([{ owner: check.id, steps: check.fix_steps ?? [] }])}
                      className="h-7 rounded-full border-divider bg-surface-inset px-3 text-[12px]"
                    >
                      {t("doctor.configure")}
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
                          className="h-7 gap-1 rounded-full border-divider bg-surface-inset px-3 text-[12px]"
                        />
                      }
                    >
                      <Terminal className="size-3" />
                      {t("doctor.manualFix")}
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-[420px]">
                      <PopoverHeader>
                        <PopoverTitle>{t("doctor.fixYourself")}</PopoverTitle>
                        <PopoverDescription>{t("doctor.pasteCommand")}</PopoverDescription>
                      </PopoverHeader>
                      <div className="flex items-start gap-2 rounded-lg border border-divider bg-surface-inset p-2">
                        <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-on-surface select-text">
                          {check.remediation_cmd}
                        </code>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t("doctor.copyCommand")}
                          onClick={() => {
                            void navigator.clipboard.writeText(check.remediation_cmd ?? "");
                            toast.success(t("doctor.commandCopied"));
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
