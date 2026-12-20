import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Copy, Cpu, Play, RefreshCw, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";
import { PoolStatus } from "../components/PoolStatus";
import { PAGE_BUTTON, PageHeader, RuntimeGlyph, RuntimeList, RuntimeRow, StatusChip } from "../components/RuntimeRow";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { usePoolState } from "../hooks/use-pool-state";
import type { DoctorCheck, KernelDescriptor } from "../ports";
import { localizeCheck } from "../lib/check-text";
import { Button } from "../primitives/button";

/** Doctor checks that describe the Deno (TypeScript and JavaScript) and Go runtimes; guidance only, never a blocker. */
const GUIDED_CHECKS = ["deno_runtime", "go_toolchain", "gonb_kernel"];

function GuidedRuntime({ check: reported }: { check: DoctorCheck }) {
  const { t, locale } = useI18n();
  const check = localizeCheck(reported, locale);
  const ok = check.severity === "ok";
  return (
    <RuntimeRow
      testId={`runtime-${check.id}`}
      glyph={<RuntimeGlyph language={check.language} />}
      title={check.title}
      status={<StatusChip tone={ok ? "ok" : "warning"}>{check.badge}</StatusChip>}
      detail={check.detail}
    >
      {!ok && check.remediation_cmd && (
        <div className="ml-14 flex items-start gap-2 rounded-xl border border-divider bg-surface-inset px-3 py-2">
          <code className="min-w-0 flex-1 break-all font-mono text-[12px] text-on-surface select-text">{check.remediation_cmd}</code>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t("runtimes.copyFor", { title: check.title })}
            onClick={() => {
              void navigator.clipboard.writeText(check.remediation_cmd ?? "");
              toast.success(t("doctor.commandCopied"));
            }}
          >
            <Copy className="size-3.5" />
          </Button>
        </div>
      )}
    </RuntimeRow>
  );
}

const ROW_BUTTON = "h-8 gap-1.5 rounded-full px-3.5 text-[12px]";

export function RuntimesView({
  trusted,
  onKernelChange,
  checks,
  checklist,
}: {
  trusted: boolean;
  onKernelChange: () => void;
  /** The app's Doctor checks, so the toolchains follow Auto-Configure without a run of their own. */
  checks: DoctorCheck[];
  /** Every language with its status and Auto-Configure, the same list as onboarding. */
  checklist?: ReactNode;
}) {
  const transport = useTransport();
  const { t } = useI18n();
  const [kernels, setKernels] = useState<KernelDescriptor[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [sqlReady, setSqlReady] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const { pool, timing } = usePoolState();
  const guided = checks.filter((c) => GUIDED_CHECKS.includes(c.id));

  const load = useCallback(async () => {
    const [found, status] = await Promise.all([
      transport.discoverKernels(),
      transport.getRuntimeStatus(),
    ]);
    setKernels(found);
    setActive(status.active_kernel);
    setSqlReady(status.sql_ready);
  }, [transport]);

  // Read again whenever the app's checks change, so a kernel set up by Auto-Configure shows at once.
  useEffect(() => {
    load().catch((err) => toast.error(String(err)));
  }, [load, checks]);

  // Runs a kernel action for `name`, then reloads this view and the shell's status.
  const act = async (name: string, action: () => Promise<void>) => {
    setPending(name);
    try {
      await action();
    } catch (err) {
      toast.error(String(err));
    }
    await load().catch((err) => toast.error(String(err)));
    setPending(null);
    onKernelChange();
  };

  const discover = () => load().catch((err) => toast.error(String(err)));

  return (
    <div className="mx-auto flex flex-col gap-6" style={{ maxWidth: 920 }}>
      <PageHeader
        icon={Cpu}
        title={t("runtimes.title")}
        subtitle={t("runtimes.subtitle")}
        actions={
          <Button variant="outline" onClick={discover} className={PAGE_BUTTON}>
            <RefreshCw aria-hidden className="size-3.5" />
            {t("runtimes.discover")}
          </Button>
        }
      />

      {checklist && (
        <section aria-label={t("runtimes.setupTitle")} className="flex flex-col gap-2">
          <h2 className="px-1 text-[11px] font-medium tracking-wide text-on-surface-muted uppercase">{t("runtimes.setupTitle")}</h2>
          {checklist}
        </section>
      )}

      {pool && <PoolStatus pool={pool} timing={timing} />}

      <RuntimeList title={t("runtimes.kernels")}>
        <RuntimeRow
          glyph={<RuntimeGlyph language="sql" />}
          title={t("runtimes.sqlTitle")}
          status={<StatusChip tone={sqlReady ? "running" : "idle"}>{sqlReady ? t("runtimes.running") : t("runtimes.idle")}</StatusChip>}
          detail={t("runtimes.sqlNote")}
          actions={
            <Button
              variant="outline"
              disabled={!sqlReady || pending === "sql"}
              onClick={() => void act("sql", () => transport.resetSql())}
              className={`${ROW_BUTTON} border-divider bg-surface-inset`}
            >
              <RotateCcw aria-hidden className="size-3.5" />
              {pending === "sql" ? t("runtimes.working") : t("runtimes.reset")}
            </Button>
          }
        />

        {(kernels ?? []).map((kernel) => {
          const running = active === kernel.name;
          const busy = pending === kernel.name;
          return (
            <RuntimeRow
              key={kernel.name}
              glyph={<RuntimeGlyph language={kernel.language} />}
              title={kernel.display_name}
              status={<StatusChip tone={running ? "running" : "idle"}>{running ? t("runtimes.running") : t("runtimes.stopped")}</StatusChip>}
              detail={kernel.spec_dir}
              monoDetail
              actions={
                running ? (
                  <>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => void act(kernel.name, () => transport.restartKernel())}
                      className={`${ROW_BUTTON} border-divider bg-surface-inset`}
                    >
                      <RotateCcw aria-hidden className="size-3.5" />
                      {busy ? t("runtimes.working") : t("runtimes.restart")}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => void act(kernel.name, () => transport.stopKernel())}
                      className={`${ROW_BUTTON} border-divider bg-surface-inset`}
                    >
                      <Square aria-hidden className="size-3" />
                      {t("runtimes.stop")}
                    </Button>
                  </>
                ) : (
                  <Button
                    disabled={busy || !trusted}
                    title={trusted ? undefined : t("runtimes.trustToStart")}
                    onClick={() => void act(kernel.name, () => transport.startKernel(kernel.name))}
                    className={`${ROW_BUTTON} bg-primary text-on-primary hover:bg-primary hover:opacity-90`}
                  >
                    <Play aria-hidden className="size-3.5" />
                    {busy ? t("runtimes.starting") : t("runtimes.start")}
                  </Button>
                )
              }
            />
          );
        })}

        {kernels === null && (
          <p role="status" className="px-5 py-4 text-[13px] text-on-surface-variant">
            {t("runtimes.looking")}
          </p>
        )}
        {kernels?.length === 0 && (
          <p className="px-5 py-4 text-[13px] text-on-surface-variant">
            {t("runtimes.noneBefore")} <code className="rounded-md bg-surface-inset px-1.5 py-0.5 font-mono text-[12px] text-on-surface">evcxr_jupyter --install</code>
            {t("runtimes.noneAfter")}
          </p>
        )}
      </RuntimeList>

      {guided.length > 0 && (
        <RuntimeList title={t("runtimes.toolchains")}>
          {guided.map((check) => (
            <GuidedRuntime key={check.id} check={check} />
          ))}
        </RuntimeList>
      )}
    </div>
  );
}
