import { useCallback, useState } from "react";
import { useTransport } from "../context/transport-context";
import type { TranslationKey } from "../i18n";
import type { LanguageId } from "../lib/language-status";
import type { DoctorCheck } from "../ports";

/** Auto-Configure steps in the order the backend runs them, each with the language it sets up. */
export const SETUP_STEPS: Record<string, { label: TranslationKey; language: LanguageId }> = {
  "xcode-clt": { label: "setup.steps.xcode-clt", language: "rust" },
  "rustup-install": { label: "setup.steps.rustup-install", language: "rust" },
  "rust-src": { label: "setup.steps.rust-src", language: "rust" },
  "evcxr-register": { label: "setup.steps.evcxr-register", language: "rust" },
  "python-env": { label: "setup.steps.python-env", language: "python" },
  "python-register": { label: "setup.steps.python-register", language: "python" },
  "deno-install": { label: "setup.steps.deno-install", language: "typescript" },
  "go-install": { label: "setup.steps.go-install", language: "go" },
  "gonb-install": { label: "setup.steps.gonb-install", language: "go" },
};

/** Deno and Go are not in the language statuses; these Doctor checks must all pass for their cells to run. */
export const GUIDED_CHECKS: Partial<Record<LanguageId, string[]>> = {
  typescript: ["deno_runtime"],
  go: ["go_toolchain", "gonb_kernel"],
};

/** What one Doctor item needs: the steps that repair it. Each step belongs to exactly one item. */
export interface SetupItem {
  /** The id of the Doctor check whose row shows these steps. */
  owner: string;
  steps: string[];
}

/** The items to repair for `language`, one per failing check; a step two checks share stays with the first. */
export function languageItems(checks: DoctorCheck[], language: LanguageId): SetupItem[] {
  const claimed = new Set<string>();
  return checks
    .filter((c) => c.severity !== "ok" && c.language === language)
    .map((c) => ({ owner: c.id, steps: (c.fix_steps ?? []).filter((id) => !claimed.has(id) && claimed.add(id)) }))
    .filter((item) => item.steps.length > 0);
}

export type StepState = "pending" | "running" | "ok" | "failed";

export interface SetupStep {
  id: string;
  state: StepState;
  /** The Doctor check this step repairs, whose row shows it. */
  owner: string;
  startedAt: number | null;
  endedAt: number | null;
}

export interface SetupRun {
  running: boolean;
  /** The language every step of the run sets up; null when the steps span several or none ran. */
  language: LanguageId | null;
  steps: SetupStep[];
  /** Every line carries the step that wrote it, so each item shows only its own log. */
  logs: { step: string; stream: "stdout" | "stderr"; text: string }[];
  /** Bytes of the running download; null unless the host knows the total size, so no percentage is invented. */
  progress: { step: string; currentBytes: number; totalBytes: number } | null;
  outcome: "ok" | "failed" | "cancelled" | null;
}

const IDLE: SetupRun = { running: false, language: null, steps: [], logs: [], progress: null, outcome: null };
const MAX_LOG_LINES = 500;

/** Whole percent of a download, from real byte counts only. */
export const percentOf = ({ currentBytes, totalBytes }: { currentBytes: number; totalBytes: number }) =>
  totalBytes > 0 ? Math.min(100, Math.floor((currentBytes / totalBytes) * 100)) : 0;

/** Runs Auto-Configure steps and tracks their progress; `onFinished` fires after every run. */
export function useAutoConfigure(onFinished: () => void) {
  const transport = useTransport();
  const [run, setRun] = useState<SetupRun>(IDLE);

  const start = useCallback(
    async (items: SetupItem[]) => {
      const owners = new Map<string, string>();
      for (const item of items) for (const id of item.steps) if (!owners.has(id)) owners.set(id, item.owner);
      const steps = Object.keys(SETUP_STEPS).filter((id) => owners.has(id));
      if (run.running || steps.length === 0) return;
      const languages = new Set(steps.map((id) => SETUP_STEPS[id].language));
      setRun({
        running: true,
        language: languages.size === 1 ? [...languages][0] : null,
        steps: steps.map((id) => ({
          id,
          state: "pending",
          owner: owners.get(id) ?? "",
          startedAt: null,
          endedAt: null,
        })),
        logs: [],
        progress: null,
        outcome: null,
      });
      const mark = (id: string, state: StepState) =>
        setRun((r) => ({
          ...r,
          progress: null,
          steps: r.steps.map((s) =>
            s.id !== id
              ? s
              : {
                  ...s,
                  state,
                  startedAt: state === "running" ? Date.now() : s.startedAt,
                  endedAt: state === "running" ? null : Date.now(),
                },
          ),
        }));
      const log = (step: string, stream: "stdout" | "stderr", text: string) =>
        setRun((r) => ({ ...r, logs: [...r.logs, { step, stream, text }].slice(-MAX_LOG_LINES) }));
      try {
        await transport.autoConfigure(steps, (e) => {
          if (e.type === "step_started") mark(e.step, "running");
          else if (e.type === "step_finished") mark(e.step, e.ok ? "ok" : "failed");
          else if (e.type === "output") log(e.step, e.stream, e.text);
          else if (e.type === "progress")
            setRun((r) => ({
              ...r,
              progress: { step: e.step, currentBytes: e.current_bytes, totalBytes: e.total_bytes },
            }));
          else setRun((r) => ({ ...r, outcome: e.cancelled ? "cancelled" : e.ok ? "ok" : "failed" }));
        });
      } catch (err) {
        log(steps[0], "stderr", String(err));
        setRun((r) => ({ ...r, outcome: "failed" }));
      }
      // A step the host never closed (a lost connection) must not keep spinning.
      setRun((r) => ({
        ...r,
        running: false,
        progress: null,
        steps: r.steps.map((s) =>
          s.state === "running" ? { ...s, state: "failed", endedAt: Date.now() } : s,
        ),
      }));
      onFinished();
    },
    [transport, run.running, onFinished],
  );

  const cancel = useCallback(() => void transport.cancelAutoConfigure().catch(() => {}), [transport]);

  return { run, start, cancel };
}
