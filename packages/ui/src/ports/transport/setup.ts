import type { DoctorCheck, SetupEvent } from "../setup";

/** The environment doctor and Auto-Configure. */
export interface SetupTransport {
  runDoctor(): Promise<DoctorCheck[]>;
  /** Returns the written path, or null when the user cancels the save dialog. */
  exportRedactedDoctorReport(): Promise<string | null>;
  // Auto-Configure: runs the whitelisted setup steps (`rust-src`, `evcxr-register`, `xcode-clt`)
  autoConfigure(steps: string[], onEvent: (event: SetupEvent) => void): Promise<void>;
  cancelAutoConfigure(): Promise<void>;
}
