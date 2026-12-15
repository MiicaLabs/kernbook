import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { PoolStatus } from "../components/PoolStatus";
import { useTransport } from "../context/transport-context";
import { usePoolState } from "../hooks/use-pool-state";
import type { KernelDescriptor } from "../ports";
import { Button } from "../primitives/button";

const LANGUAGE_PILL: Record<string, string> = {
  rust: "bg-terracotta-container text-on-terracotta-container",
  python: "bg-primary-container text-on-primary-container",
};

export function RuntimesView({ trusted, onKernelChange }: { trusted: boolean; onKernelChange: () => void }) {
  const transport = useTransport();
  const [kernels, setKernels] = useState<KernelDescriptor[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [sqlReady, setSqlReady] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const { pool, timing } = usePoolState();

  const load = useCallback(async () => {
    const [found, status] = await Promise.all([
      transport.discoverKernels(),
      transport.getRuntimeStatus(),
    ]);
    setKernels(found);
    setActive(status.active_kernel);
    setSqlReady(status.sql_ready);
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
            Runtimes
          </h1>
          <p className="text-[14px] text-on-surface-variant">
            Jupyter kernels found on this machine. One kernel runs at a time.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => load().catch((err) => toast.error(String(err)))}
          className="h-8 rounded-full bg-surface-panel border-divider text-xs shrink-0"
        >
          Discover Kernels
        </Button>
      </div>

      {kernels === null && (
        <p role="status" className="text-[13px] text-on-surface-variant">
          Looking for kernels…
        </p>
      )}

      {kernels?.length === 0 && (
        <section className="rounded-[14px] bg-surface-inset border border-divider p-4 text-[13px] text-on-surface-variant">
          No kernel detected. Install one, for example{" "}
          <code className="font-mono text-[11px] text-on-surface">evcxr_jupyter --install</code>,
          then press Discover Kernels.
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
              SQL • DuckDB (Embedded)
            </h2>
            {sqlReady ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-container text-on-emerald-container font-mono text-[11px]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald kernel-breathe" />
                <span>Running</span>
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-surface-inset border border-divider font-mono text-[11px] text-on-surface-variant">
                Idle
              </span>
            )}
          </div>
          <p className="text-[13px] text-on-surface-variant">
            In-process, in-memory. Starts on the first SQL cell; tables live until Reset.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!sqlReady || pending === "sql"}
          onClick={() => void act("sql", () => transport.resetSql())}
          className="h-7 rounded-full bg-surface-inset border-divider text-[11px] shrink-0"
        >
          {pending === "sql" ? "Working…" : "Reset"}
        </Button>
      </article>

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
                    <span>Running</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-surface-inset border border-divider font-mono text-[11px] text-on-surface-variant">
                    Stopped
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
                    {busy ? "Working…" : "Restart"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void act(kernel.name, () => transport.stopKernel())}
                    className="h-7 rounded-full bg-surface-inset border-divider text-[11px]"
                  >
                    Stop
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  disabled={busy || !trusted}
                  title={trusted ? undefined : "Trust this folder to start a kernel"}
                  onClick={() => void act(kernel.name, () => transport.startKernel(kernel.name))}
                  className="h-7 rounded-full bg-primary text-on-primary text-[11px]"
                >
                  {busy ? "Starting…" : "Start"}
                </Button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
