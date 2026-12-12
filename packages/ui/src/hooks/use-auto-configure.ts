import { useCallback, useState } from "react";
import { useTransport } from "../context/transport-context";
import type { DoctorCheck } from "../ports";

/** Auto-Configure steps in the order the backend runs them. */
export const SETUP_STEPS: Record<string, string> = {
  "xcode-clt": "Xcode Command Line Tools",
  "rust-src": "rust-src component",
  "evcxr-install": "Install evcxr_jupyter",
  "evcxr-register": "Register Rust kernel",
};

/** Distinct Auto-Configure steps that repair the failing checks. */
export const pendingFixSteps = (checks: DoctorCheck[]) => [
  ...new Set(checks.filter((c) => c.severity !== "ok").flatMap((c) => c.fix_steps ?? [])),
];

export type StepState = "pending" | "running" | "ok" | "failed";

export interface SetupRun {
  running: boolean;
  steps: { id: string; state: StepState }[];
  logs: { stream: "stdout" | "stderr"; text: string }[];
  outcome: "ok" | "failed" | "cancelled" | null;
}

const IDLE: SetupRun = { running: false, steps: [], logs: [], outcome: null };
const MAX_LOG_LINES = 500;

/** Runs Auto-Configure steps and tracks their progress; `onFinished` fires after every run. */
export function useAutoConfigure(onFinished: () => void) {
  const transport = useTransport();
  const [run, setRun] = useState<SetupRun>(IDLE);

  const start = useCallback(
    async (ids: string[]) => {
      const steps = Object.keys(SETUP_STEPS).filter((id) => ids.includes(id));
      if (run.running || steps.length === 0) return;
      setRun({
        running: true,
        steps: steps.map((id) => ({ id, state: "pending" })),
        logs: [],
        outcome: null,
      });
      const mark = (id: string, state: StepState) =>
        setRun((r) => ({ ...r, steps: r.steps.map((s) => (s.id === id ? { ...s, state } : s)) }));
      const log = (stream: "stdout" | "stderr", text: string) =>
        setRun((r) => ({ ...r, logs: [...r.logs, { stream, text }].slice(-MAX_LOG_LINES) }));
      try {
        await transport.autoConfigure(steps, (e) => {
          if (e.type === "step_started") mark(e.step, "running");
          else if (e.type === "step_finished") mark(e.step, e.ok ? "ok" : "failed");
          else if (e.type === "output") log(e.stream, e.text);
          else setRun((r) => ({ ...r, outcome: e.cancelled ? "cancelled" : e.ok ? "ok" : "failed" }));
        });
      } catch (err) {
        log("stderr", String(err));
        setRun((r) => ({ ...r, outcome: "failed" }));
      }
      setRun((r) => ({ ...r, running: false }));
      onFinished();
    },
    [transport, run.running, onFinished],
  );

  const cancel = useCallback(() => void transport.cancelAutoConfigure().catch(() => {}), [transport]);

  return { run, start, cancel };
}
