import type { DoctorCheck, KernelDescriptor } from "../ports";

export type LanguageId = "notes" | "sql" | "python" | "rust";
export type LanguageState = "ready" | "missing" | "checking" | "configuring";

export interface LanguageStatus {
  id: LanguageId;
  name: string;
  state: LanguageState;
}

// Doctor only checks the Rust toolchain today; a Rust cell needs all of these.
const RUST_CHECKS = ["rustc", "rust-src", "xcode-clt", "evcxr"];

/**
 * What each v1 language needs on this machine. Notes and SQL ship with the app. Python is a discovered kernel and
 * Rust is the Doctor toolchain checks. `kernels` is null until the first discovery returns.
 */
export function languageStatuses({
  kernels,
  checks,
  checking,
  configuring,
}: {
  kernels: KernelDescriptor[] | null;
  checks: DoctorCheck[];
  checking: boolean;
  /** The language an Auto-Configure run is setting up, if any. */
  configuring: LanguageId | null;
}): LanguageStatus[] {
  const rustReady = RUST_CHECKS.every((id) => checks.find((c) => c.id === id)?.severity === "ok");
  const rust: LanguageState = configuring === "rust" ? "configuring" : rustReady ? "ready" : checking ? "checking" : "missing";
  const python: LanguageState =
    kernels === null
      ? "checking"
      : kernels.some((k) => k.language.toLowerCase() === "python")
        ? "ready"
        : "missing";
  return [
    { id: "notes", name: "Notes", state: "ready" },
    { id: "sql", name: "SQL", state: "ready" },
    { id: "python", name: "Python", state: python },
    { id: "rust", name: "Rust", state: rust },
  ];
}
