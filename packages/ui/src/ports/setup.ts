export interface DoctorCheck {
  id: string;
  title: string;
  detail: string;
  badge: string;
  severity: "ok" | "warning" | "error";
  /** The language this check belongs to; Configure for a language runs only the steps of its checks. */
  language?: "python" | "rust" | "typescript" | "go" | null;
  /** Short name of the check to fix first (for example `rustc`); Configure waits for it. */
  requires?: string | null;
  remediation_cmd?: string | null;
  /** Auto-Configure step ids that repair this check, in run order. */
  fix_steps?: string[];
}

export type SetupEvent =
  | { type: "step_started"; step: string }
  | { type: "output"; step: string; stream: "stdout" | "stderr"; text: string }
  /** Bytes of a verified download; only sent while the total size is known. */
  | { type: "progress"; step: string; current_bytes: number; total_bytes: number }
  | { type: "step_finished"; step: string; ok: boolean }
  /** Last event of a run; `ok` is false when a step failed or the run was cancelled. */
  | { type: "done"; ok: boolean; cancelled: boolean };
