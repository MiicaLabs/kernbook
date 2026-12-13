# Contributing to kernbook

Thank you for your interest in contributing to **kernbook**! Whether you are fixing a bug, adding a language runtime adapter, improving accessibility, or refining documentation, your help is welcome.

---

## Project Architecture & Boundaries

kernbook uses a lean 4-crate Rust workspace paired with a Tauri v2 desktop shell and a React 19 + Tailwind v4 + CodeMirror 6 frontend:

| Path | Responsibility | Hard Rules |
| :--- | :--- | :--- |
| `crates/kernbook-core` | Pure domain models, `.md` / `.ipynb` codec, execution events | **Zero OS, filesystem, or network I/O.** Must stay 100% unit-testable and deterministic. |
| `crates/kernbook-runtime` | ZeroMQ Jupyter kernel client (`jupyter-zmq-client`), EvCxR cache helpers, Doctor checks | Run kernels as isolated child processes (`kill_on_drop(true)`). Stream events over `tokio::sync::mpsc`. |
| `crates/kernbook-storage` | Atomic file writes, single-writer SQLite WAL actor, OS Keychain (`keyring`) | Never write secrets to `.md`, `.ipynb`, or SQLite. Keep SQLite writes serialized through `DbWriter`. |
| `apps/desktop/src-tauri` | Thin Tauri v2 shell, IPC commands, `Channel` streaming, per-window ACL | Keep business logic out of `src-tauri`. Maintain least-privilege `capabilities/` and strict CSP. |
| `packages/ui` (`@kernbook/ui`) | React 19, TypeScript, Tailwind v4 (Quiet Studio tokens), CodeMirror 6. Shared UI with **zero** `@tauri-apps/api` imports; talks to the host through `KernbookTransport` (`src/ports.ts`) |
| `apps/desktop` | Vite app that injects the Tauri transport (`src/tauri-adapter.ts`) into `@kernbook/ui` | No CDN dependencies at runtime; respect WCAG 2.2 AA contrast (`>= 4.5:1`) and `prefers-reduced-motion`. |

---

## Local Development Setup (macOS)

### Prerequisites
- **Rust** `1.96+` (`rustup update stable` and `rustup component add rust-src`)
- **Xcode Command Line Tools** (`xcode-select --install`)
- **Node.js** `22+` and **pnpm** `10+`
- **Bundled sidecars** (`uv` and `evcxr_jupyter`, needed to build the desktop app and run its Rust checks):
  ```bash
  scripts/fetch-sidecars.sh   # host architecture; takes a few minutes on Intel, where evcxr_jupyter is compiled
  ```
- **Tauri CLI**:
  ```bash
  cargo install tauri-cli --locked
  ```

### Running Locally
```bash
# Install workspace dependencies (single root lockfile)
pnpm install

# Run the headless Milestone 1 Rust kernel proof (no UI)
cargo run -p kernbook-runtime --example run_rust_cell

# Launch the full macOS desktop app in dev mode
cd apps/desktop && cargo tauri dev
```

---

## Testing & Verification Checklist

Run these checks locally before opening a pull request:

```bash
# 1. Build frontend dist (required by Tauri's compile-time frontendDist check)
pnpm typecheck
pnpm build:desktop

# 2. Rust formatting & strict Clippy
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings

# 3. Rust unit tests (NOTE: do NOT pass --all-features due to mutually exclusive
#    async/crypto backends in jupyter-zmq-client)
cargo test --workspace

# 4. Supply-chain & license audit (install via `cargo install cargo-deny`)
cargo deny check
```

### Manual E2E
Scenarios to run by hand in the real app (Touch ID, Keychain, kernels) live in [`docs/manual-e2e.md`](docs/manual-e2e.md). Add a section there with every feature that those checks cover.

### E2E Testing Notes (Tauri v2)
- Isolated UI tests should use **Playwright** with a mock `KernbookTransport` (`packages/ui/src/ports.ts`).
- Full desktop E2E tests on macOS use **WebdriverIO** (`@wdio/tauri-service`) with `tauri-plugin-wdio-webdriver`. **Never** enable `tauri-plugin-wdio-webdriver` in release builds—gate it strictly behind `cfg(debug_assertions)` or a dedicated Cargo test feature.

---

## Coding & Security Standards

- **No `unwrap()` or `expect()` on external input** (files, IPC payloads, ZeroMQ frames, environment variables). Use typed `thiserror` errors in crates and surface actionable messages to the UI.
- **No blocking I/O on the UI or async executor threads.** Offload synchronous disk/SQLite operations to `tokio::task::spawn_blocking` or the dedicated `DbWriter` thread.
- **Enterprise TLS & Secrets:** If adding HTTP clients, prefer `rustls-platform-verifier` over hardcoded root bundles so corporate TLS proxies work. Store all credentials in the OS Keychain via `kernbook-storage::secrets`.
- **Workspace Trust:** Any new feature that executes local binaries, build scripts, or untrusted HTML must respect Restricted Mode (`AppState::trusted`).
- **Accessibility & Motion:** New UI controls must support full keyboard navigation, visible focus states, and `@media (prefers-reduced-motion: reduce)`.

---

## Pull Request Process

1. Fork the repository and create a focused branch (`feat/...`, `fix/...`, `docs/...`).
2. Keep pull requests scoped to a single concern with clear before/after descriptions (include screenshots or short clips for UI changes in both **Quiet Studio Light** and **Dark** modes).
3. Ensure all CI checks pass cleanly.
4. By submitting a contribution, you agree that your work will be dual-licensed under **MIT OR Apache-2.0**, matching the rest of the repository.

---

## Reporting Security Issues

Please **do not** open public GitHub issues for security vulnerabilities (such as Workspace Trust bypasses, CSP/ACL escapes, or Keychain leaks). Report them privately via GitHub Security Advisories in the repository's **Security** tab.
