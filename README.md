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

Scaffold. The runtimes list is static (it shows "not connected"), and the Settings view only has the theme switch. Cells run only after you trust the workspace.
