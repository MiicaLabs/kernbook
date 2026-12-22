import type { DoctorCheck, KernelDescriptor } from "../../ports";
import { mockReady } from "./state";

/** The kernels the demo has registered so far. */
export const mockKernels = (): KernelDescriptor[] => [
  ...(mockReady.evcxr
    ? [
        {
          name: "rust",
          display_name: "Rust",
          language: "rust",
          spec_dir: "/Users/macbook/Library/Application Support/dev.kernbook.app/kernels/rust",
        },
      ]
    : []),
  ...(mockReady.python
    ? [
        {
          name: "python3",
          display_name: "Python 3",
          language: "python",
          spec_dir: "/Users/macbook/Library/Application Support/dev.kernbook.app/kernels/python3",
        },
      ]
    : []),
];

/** The doctor's checks, following what the demo's Configure runs have set up. */
export const mockDoctorChecks = (): DoctorCheck[] => [
  mockReady.rustc
    ? {
        id: "rustc",
        title: "rustc 1.98.0",
        detail: "/Users/demo/.rustup/toolchains/stable-aarch64-apple-darwin",
        badge: "Verified",
        severity: "ok",
        language: "rust",
      }
    : {
        id: "rustc",
        title: "rustc not found",
        detail: "Install Rust toolchain via rustup",
        badge: "Missing",
        severity: "error",
        language: "rust",
        remediation_cmd: "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh",
        fix_steps: ["rustup-install"],
      },
  mockReady.rustSrc
    ? {
        id: "rust-src",
        title: "rust-src component",
        detail: "Required for EvCxR & completions",
        badge: "Installed",
        severity: "ok",
        language: "rust",
      }
    : {
        id: "rust-src",
        title: "rust-src component",
        detail: "Required for EvCxR & completions",
        badge: "Missing",
        severity: "warning",
        language: "rust",
        requires: mockReady.rustc ? null : "rustc",
        remediation_cmd: "rustup component add rust-src",
        fix_steps: ["rust-src"],
      },
  mockReady.evcxr
    ? {
        id: "evcxr",
        title: "evcxr_jupyter",
        detail: "Rust ZeroMQ kernel registered",
        badge: "Ready",
        severity: "ok",
        language: "rust",
      }
    : {
        id: "evcxr",
        title: "evcxr_jupyter",
        detail: "Bundled with the app, no Rust kernelspec registered",
        badge: "Not Registered",
        severity: "warning",
        language: "rust",
        remediation_cmd: "evcxr_jupyter --install",
        fix_steps: ["evcxr-register"],
      },
  {
    id: "xcode-clt",
    title: "Xcode Command Line Tools",
    detail: "Apple clang linker ready",
    badge: "Verified",
    severity: "ok",
    language: "rust",
  },
  mockReady.python
    ? {
        id: "python",
        title: "Python kernel",
        detail: "Python 3 • Jupyter kernel found",
        badge: "Ready",
        severity: "ok",
        language: "python",
      }
    : {
        id: "python",
        title: "Python kernel",
        detail: "No Python kernel (ipykernel) found",
        badge: "Missing",
        severity: "error",
        language: "python",
        remediation_cmd: "python3 -m pip install --user ipykernel && python3 -m ipykernel install --user",
        fix_steps: ["python-env", "python-register"],
      },
];
