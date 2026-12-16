import { useCallback, useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { PoolStatus } from "../components/PoolStatus";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { usePoolState } from "../hooks/use-pool-state";
import type { DoctorCheck, KernelDescriptor } from "../ports";
import { Button } from "../primitives/button";

const LANGUAGE_PILL: Record<string, string> = {
  rust: "bg-terracotta-container text-on-terracotta-container",
  python: "bg-primary-container text-on-primary-container",
  typescript: "bg-sky-container text-on-sky-container",
  go: "bg-emerald-container text-on-emerald-container",
};

/** Doctor checks that describe the Deno (TypeScript and JavaScript) and Go runtimes; guidance only, never a blocker. */
const GUIDED_CHECKS = ["deno_runtime", "go_toolchain", "gonb_kernel"];

function GuidedRuntime({ check }: { check: DoctorCheck }) {
  const { t } = useI18n();
  return (
    <article
      data-testid={`runtime-${check.id}`}
      className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-1.5"
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
            LANGUAGE_PILL[check.language ?? ""] ?? "bg-surface-inset border border-divider text-on-surface-variant"
          }`}
        >
          {check.language === "typescript" ? "ts / js" : check.language}
        </span>
        <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">{check.title}</h2>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
            check.severity === "ok" ? "bg-emerald-container text-on-emerald-container" : "bg-amber-container text-on-amber-container"
          }`}
        >
          {check.badge}
        </span>
      </div>
      <p className="text-[13px] text-on-surface-variant">{check.detail}</p>
      {check.severity !== "ok" && check.remediation_cmd && (
        <div className="flex items-start gap-2 rounded-lg border border-divider bg-surface-inset p-2">
          <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-on-surface select-text">
            {check.remediation_cmd}
          </code>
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
    </article>
  );
}

export function RuntimesView({ trusted, onKernelChange }: { trusted: boolean; onKernelChange: () => void }) {
  const transport = useTransport();
  const { t } = useI18n();
  const [kernels, setKernels] = useState<KernelDescriptor[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [sqlReady, setSqlReady] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [guided, setGuided] = useState<DoctorCheck[]>([]);
  const { pool, timing } = usePoolState();

  const load = useCallback(async () => {
    const [found, status] = await Promise.all([
      transport.discoverKernels(),
      transport.getRuntimeStatus(),
    ]);
    setKernels(found);
    setActive(status.active_kernel);
    setSqlReady(status.sql_ready);
    // A failing Doctor run must not hide the kernels, so its error is ignored here.
    const checks = await transport.runDoctor().catch(() => []);
    setGuided(checks.filter((c) => GUIDED_CHECKS.includes(c.id)));
  }, [transport]);

  useEffect(() => {
    load().catch((err) => toast.error(String(err)));
  }, [load]);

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

  return (
    <div className="mx-auto flex flex-col gap-4" style={{ maxWidth: 920 }}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface mb-1">
            {t("runtimes.title")}
          </h1>
          <p className="text-[14px] text-on-surface-variant">
            {t("runtimes.subtitle")}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => load().catch((err) => toast.error(String(err)))}
          className="h-8 rounded-full bg-surface-panel border-divider text-xs shrink-0"
        >
          {t("runtimes.discover")}
        </Button>
      </div>

      {kernels === null && (
        <p role="status" className="text-[13px] text-on-surface-variant">
          {t("runtimes.looking")}
        </p>
      )}

      {kernels?.length === 0 && (
        <section className="rounded-[14px] bg-surface-inset border border-divider p-4 text-[13px] text-on-surface-variant">
          {t("runtimes.noneBefore")}{" "}
          <code className="font-mono text-[11px] text-on-surface">evcxr_jupyter --install</code>,
          {t("runtimes.noneAfter")}
        </section>
      )}

      {pool && <PoolStatus pool={pool} timing={timing} />}

      <article className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-sky-container text-on-sky-container">
              sql
            </span>
            <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
              {t("runtimes.sqlTitle")}
            </h2>
            {sqlReady ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-container text-on-emerald-container font-mono text-[11px]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald kernel-breathe" />
                <span>{t("runtimes.running")}</span>
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-surface-inset border border-divider font-mono text-[11px] text-on-surface-variant">
                {t("runtimes.idle")}
              </span>
            )}
          </div>
          <p className="text-[13px] text-on-surface-variant">
            {t("runtimes.sqlNote")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!sqlReady || pending === "sql"}
          onClick={() => void act("sql", () => transport.resetSql())}
          className="h-7 rounded-full bg-surface-inset border-divider text-[11px] shrink-0"
        >
          {pending === "sql" ? t("runtimes.working") : t("runtimes.reset")}
        </Button>
      </article>

      {guided.map((check) => (
        <GuidedRuntime key={check.id} check={check} />
      ))}

      {(kernels ?? []).map((kernel) => {
        const running = active === kernel.name;
        const busy = pending === kernel.name;
        return (
          <article
            key={kernel.name}
            className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex items-start justify-between gap-3"
          >
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                    LANGUAGE_PILL[kernel.language] ??
                    "bg-surface-inset border border-divider text-on-surface-variant"
                  }`}
                >
                  {kernel.language || "kernel"}
                </span>
                <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
                  {kernel.display_name}
                </h2>
                {running ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-container text-on-emerald-container font-mono text-[11px]">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald kernel-breathe" />
                    <span>{t("runtimes.running")}</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-surface-inset border border-divider font-mono text-[11px] text-on-surface-variant">
                    {t("runtimes.stopped")}
                  </span>
                )}
              </div>
              <p className="font-mono text-[11px] text-on-surface-muted truncate">
                {kernel.spec_dir}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {running ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void act(kernel.name, () => transport.restartKernel())}
                    className="h-7 rounded-full bg-surface-inset border-divider text-[11px]"
                  >
                    {busy ? t("runtimes.working") : t("runtimes.restart")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void act(kernel.name, () => transport.stopKernel())}
                    className="h-7 rounded-full bg-surface-inset border-divider text-[11px]"
                  >
                    {t("runtimes.stop")}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  disabled={busy || !trusted}
                  title={trusted ? undefined : t("runtimes.trustToStart")}
                  onClick={() => void act(kernel.name, () => transport.startKernel(kernel.name))}
                  className="h-7 rounded-full bg-primary text-on-primary text-[11px]"
                >
                  {busy ? t("runtimes.starting") : t("runtimes.start")}
                </Button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
