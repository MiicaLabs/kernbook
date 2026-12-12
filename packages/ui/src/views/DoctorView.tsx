import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import type { DoctorCheck } from "../ports";
import { Button } from "../primitives/button";

export function DoctorView() {
  const transport = useTransport();
  const [checks, setChecks] = useState<DoctorCheck[]>([]);
  const [loading, setLoading] = useState(false);

  const runChecks = async () => {
    setLoading(true);
    try {
      const result = await transport.runDoctor();
      setChecks(result);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runChecks();
  }, []);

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
          <Button
            disabled={loading}
            onClick={() => void runChecks()}
            className="h-8 rounded-full bg-primary text-on-primary text-xs"
          >
            {loading ? "Checking…" : "Re-run Checks"}
          </Button>
        </div>
      </div>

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

              {check.remediation_cmd && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(check.remediation_cmd ?? "");
                    toast.success(`Copied: ${check.remediation_cmd}`);
                  }}
                  className="px-2.5 py-0.5 rounded-full bg-surface-inset border border-divider font-mono text-[11px] text-on-surface hover:border-outline"
                >
                  {check.remediation_cmd}
                </button>
              )}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
