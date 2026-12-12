<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockups/lockup-horizontal-dark.svg">
    <img src="assets/brand/lockups/lockup-horizontal-light.svg" alt="kernbook" height="64">
  </picture>
</p>

# kernbook

Plain-markdown notebooks with Rust (EvCxR) and Python kernels, as a macOS desktop app built on Tauri v2.

A notebook is a `.md` file: YAML frontmatter plus fenced code blocks. `.ipynb` is not supported yet.

## Layout

| Path | Role |
|------|------|
| `crates/kernbook-core` | Domain models and the `.md` codec. No I/O. |
| `crates/kernbook-runtime` | Jupyter-over-ZeroMQ client (EvCxR, Python) and environment Doctor checks. |
| `crates/kernbook-storage` | Atomic file writes, SQLite (WAL) writer, macOS Keychain secrets. |
| `apps/desktop/src-tauri` | Thin Tauri shell: IPC commands, `Channel` streaming of cell output, window ACL. |
| `packages/ui` | `@kernbook/ui`: shared React 19, Tailwind v4, CodeMirror 6 UI. No Tauri imports; the host injects a `KernbookTransport`. |
| `apps/desktop` | Vite app that wires `@kernbook/ui` to Tauri (`src/tauri-adapter.ts`). |

Secrets live in the Keychain, never in notebooks.

## Requirements

- macOS
- Rust (stable) and the [Tauri v2 prerequisites](https://tauri.app/start/prerequisites/)
- Node 20+ and [pnpm](https://pnpm.io) (a single root workspace)
- Optional kernels: `evcxr_jupyter` for Rust, `ipykernel` for Python. The Doctor view reports what is missing.

## Develop

```sh
pnpm install
cd apps/desktop && cargo tauri dev   # needs `cargo install tauri-cli --version "^2"`
```

Frontend only: `pnpm dev:desktop`, then open http://localhost:5173. IPC calls fail outside the Tauri shell.

## Build and check

```sh
cd apps/desktop && cargo tauri build
cargo check --workspace
pnpm typecheck
```

## Shortcuts

- ⌘K: command palette
- ⌘,: settings

## Status

Working:

- Notebooks are `.md` files: New, Open, Open Folder, Save, Save As. The last folder and notebook reopen at launch, and closing the window with unsaved edits asks first.
- Cells run on a Rust (EvCxR) or Python (ipykernel) kernel, one kernel at a time. Kernelspecs are found in `$JUPYTER_PATH`, `~/Library/Jupyter/kernels`, `/opt/homebrew/share/jupyter/kernels` and `/usr/local/share/jupyter/kernels`. Run, Run All, interrupt, restart and stop work.
- Crates listed in the notebook frontmatter are loaded with `:dep` before a Rust kernel runs a cell. Add one as `name` or `name@version` from the Inspector; errors show in the UI. Removing a crate asks for a kernel restart, because EvCxR cannot unload crates.
- Workspace Trust is kept per folder in SQLite. Every folder starts in Restricted Mode (cells do not run) until you trust it. Without a saved folder the app opens on Welcome, never on `$HOME`.
- Settings: theme, Reduce Motion, canvas width, execution counters and Workspace Trust. They are saved and restored at launch.
- Doctor checks the environment, Auto-Configure repairs it, and secrets live in the Keychain.

Not yet:

- `.ipynb` files, SQL cells (DuckDB is planned) and the Variables panel.
