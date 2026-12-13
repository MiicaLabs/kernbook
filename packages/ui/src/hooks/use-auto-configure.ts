import { useCallback, useState } from "react";
import { useTransport } from "../context/transport-context";
import type { LanguageId } from "../lib/language-status";
import type { DoctorCheck } from "../ports";

/** Auto-Configure steps in the order the backend runs them, each with the language it sets up. */
export const SETUP_STEPS: Record<string, { label: string; language: LanguageId }> = {
  "xcode-clt": { label: "Apple command line tools", language: "rust" },
  "rustup-install": { label: "Install the Rust toolchain", language: "rust" },
  "rust-src": { label: "Add rust-src", language: "rust" },
  "evcxr-install": { label: "Build the Rust kernel", language: "rust" },
  "evcxr-register": { label: "Register the Rust kernel", language: "rust" },
  "uv-install": { label: "Download uv", language: "python" },
  "python-env": { label: "Create the Python environment", language: "python" },
  "python-register": { label: "Register the Python kernel", language: "python" },
};

/** Distinct Auto-Configure steps that repair the failing checks, only those of `language`'s checks when given. */
export const pendingFixSteps = (checks: DoctorCheck[], language?: LanguageId) => [
  ...new Set(
    checks
      .filter((c) => c.severity !== "ok" && (!language || c.language === language))
      .flatMap((c) => c.fix_steps ?? []),
  ),
];

export type StepState = "pending" | "running" | "ok" | "failed";

export interface SetupRun {
  running: boolean;
  /** The language every step of the run sets up; null when the steps span several or none ran. */
  language: LanguageId | null;
  steps: { id: string; state: StepState }[];
  logs: { stream: "stdout" | "stderr"; text: string }[];
  outcome: "ok" | "failed" | "cancelled" | null;
}

const IDLE: SetupRun = { running: false, language: null, steps: [], logs: [], outcome: null };
const MAX_LOG_LINES = 500;

/** Runs Auto-Configure steps and tracks their progress; `onFinished` fires after every run. */
export function useAutoConfigure(onFinished: () => void) {
  const transport = useTransport();
  const [run, setRun] = useState<SetupRun>(IDLE);

  const start = useCallback(
    async (ids: string[]) => {
      const steps = Object.keys(SETUP_STEPS).filter((id) => ids.includes(id));
      if (run.running || steps.length === 0) return;
      const languages = new Set(steps.map((id) => SETUP_STEPS[id].language));
      setRun({
        running: true,
        language: languages.size === 1 ? [...languages][0] : null,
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
