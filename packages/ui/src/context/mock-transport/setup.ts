import type { SetupTransport } from "../../ports";
import { mockDoctorChecks } from "./doctor";
import { mock, mockReady } from "./state";

const MOCK_LOG_DELAY_MS = 120;
/** Verified downloads of the demo run, with the size the real host would read from Content-Length. */
const MOCK_DOWNLOAD_BYTES: Record<string, number> = { "rustup-install": 19_100_000 };
const MOCK_DOWNLOAD_PARTS = 8;
const MOCK_DOWNLOAD_DELAY_MS = 250;
const MOCK_STEP_LOG: Record<string, string[]> = {
  "xcode-clt": ["Opening Apple's installer…", "Waiting for the installation to finish…", "The Command Line Tools are installed."],
  "rustup-install": [
    "Downloading https://static.rust-lang.org/rustup/archive/1.29.3/aarch64-apple-darwin/rustup-init",
    "  18.2 of 18.2 MB",
    "SHA-256 verified: 63752a19…",
    "Running rustup-init for the current user.",
    "info: installing component 'rust-src'",
  ],
  "rust-src": ["info: component 'rust-src' is up to date"],
  "evcxr-register": ["Registered the rust kernel in the app's kernels folder"],
  "python-env": ["Creating the Python environment", "Using CPython 3.13", "Installing ipykernel"],
  "python-register": ["Registered the python3 kernel in the app's kernels folder"],
};

export const mockSetup: SetupTransport = {
  runDoctor: async () => mockDoctorChecks(),
  exportRedactedDoctorReport: async () => null,
  autoConfigure: async (steps, onEvent) => {
    mock.setupCancelled = false;
    const cancelNow = (step: string) => {
      if (!mock.setupCancelled) return false;
      onEvent({ type: "step_finished", step, ok: false });
      onEvent({ type: "done", ok: false, cancelled: true });
      return true;
    };
    for (const step of steps) {
      onEvent({ type: "step_started", step });
      const total = MOCK_DOWNLOAD_BYTES[step];
      for (let part = 1; total && part <= MOCK_DOWNLOAD_PARTS; part++) {
        await new Promise((r) => setTimeout(r, MOCK_DOWNLOAD_DELAY_MS));
        if (cancelNow(step)) return;
        const received = Math.round((total * part) / MOCK_DOWNLOAD_PARTS);
        onEvent({ type: "progress", step, current_bytes: received, total_bytes: total });
      }
      for (const text of MOCK_STEP_LOG[step] ?? [`${step}: done`]) {
        await new Promise((r) => setTimeout(r, MOCK_LOG_DELAY_MS));
        if (cancelNow(step)) return;
        onEvent({ type: "output", step, stream: "stdout", text });
      }
      if (step === "python-register") mockReady.python = true;
      if (step === "rustup-install") mockReady.rustc = mockReady.rustSrc = true;
      if (step === "rust-src") mockReady.rustSrc = true;
      if (step === "evcxr-register") mockReady.evcxr = true;
      onEvent({ type: "step_finished", step, ok: true });
    }
    onEvent({ type: "done", ok: true, cancelled: false });
  },
  cancelAutoConfigure: async () => {
    mock.setupCancelled = true;
  },
};
