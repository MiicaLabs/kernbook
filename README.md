<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockups/lockup-horizontal-dark.svg">
    <img src="assets/brand/lockups/lockup-horizontal-light.svg" alt="kernbook" height="136">
  </picture>
</p>

<p align="center"><strong>A native, local-first, polyglot engineering notebook for plain Markdown.</strong></p>

**kernbook** is a native desktop app for executable notebooks stored as plain Markdown (`.md`). It talks to the open Jupyter protocol over ZeroMQ and to embedded engines, keeping every notebook Git-friendly, local-first, and free of embedded generative AI.

**kernbook runs Rust (EvCxR), Python (ipykernel), SQL (embedded DuckDB), TypeScript and JavaScript (Deno), and Go (gonb).** Notes are written in Markdown with a Tiptap editor, and a notebook folder can sync through Git and GitHub. The UI is available in English and French. kernbook runs on macOS and Linux (`x86_64`).

A notebook is a plain `.md` file: YAML frontmatter plus Markdown notes and fenced code blocks. Execution outputs, PIDs, ports, and secrets are never written into `.md` files.

## Principles

- **Plain, diff-friendly `.md` on disk:** Standard Markdown files that open cleanly in any editor or Git diff.
- **Local-first & native:** Tauri v2 and Rust with zero cloud lock-in and zero telemetry. Network access is limited to what you start (Git sync, GitHub sign-in, runtime setup) and an optional read-only release check.
- **Zero embedded AI:** No LLM sidebars or prompt wrappers in the desktop app. A programmable CLI and local `stdio` MCP bridge are planned in `v1.2` so external tools can drive kernbook cleanly.
- **Focused engineering scope:** Built for executable notes, prototyping, and runbooks—no knowledge-graph or wikilink bloat.

## Layout

| Path | Role |
|------|------|
| `crates/kernbook-core` | Domain models and the lossless `.md` codec. No I/O. |
| `crates/kernbook-runtime` | Jupyter-over-ZeroMQ client (EvCxR, Python, Deno, Go `gonb`), embedded DuckDB SQL runner, isolated `BackgroundTaskActor` (`setpgid`), and environment Doctor checks. |
| `crates/kernbook-storage` | Atomic file writes, SQLite (WAL) output cache & Workspace Trust store, macOS Keychain and Linux D-Bus Secret Service integration. |
| `apps/desktop/src-tauri` | Thin Tauri v2 shell: IPC commands, `Channel` streaming of cell output, workspace path confinement, and window ACL. |
| `packages/ui` | `@kernbook/ui`: shared React 19, Tailwind v4, CodeMirror 6, and Tiptap 3 UI. No Tauri imports; the host injects a `KernbookTransport`. |
| `apps/desktop` | Vite app that wires `@kernbook/ui` to Tauri (`src/tauri-adapter.ts`). |
| `assets/brand` | Visual identity "Les Feuillets Polyglottes": OS icons, marks, lockups, tray icons, DMG and installer art, web favicons, and social previews. |

Secrets live in the OS Keychain (macOS) or D-Bus Secret Service (Linux), never in notebooks.

## Requirements

- macOS 13+, or Linux `x86_64` (Windows is on the roadmap)
- Node 22+ and [pnpm](https://pnpm.io) (single root workspace)
- Rust (stable) and the [Tauri v2 prerequisites](https://tauri.app/start/prerequisites/)
- Runtimes and kernels (all optional except embedded DuckDB SQL):
  - **Rust:** `evcxr_jupyter` (bundled with the app; requires a local Rust toolchain)
  - **Python:** `ipykernel` (installed in an app-managed environment via bundled `uv`)
  - **SQL:** embedded DuckDB (built in, zero external setup)
  - **TypeScript and JavaScript:** [Deno](https://deno.com) 1.37 or newer (`brew install deno`), providing `deno jupyter`. TypeScript and JavaScript cells share one kernel.
  - **Go:** `go`, plus `gonb`, `goimports`, and `gopls`. Doctor shows the exact install commands: `brew install go`, then `go install github.com/janpfeifer/gonb@latest`, `go install golang.org/x/tools/cmd/goimports@latest`, and `go install golang.org/x/tools/gopls@latest`.

The Doctor view reports what is missing, and Configure sets up Python and Rust from the app (`rustup`, `rust-src`, the Rust and Python kernels, Xcode Command Line Tools). Deno and Go are not auto-installed by the app: a missing runtime shows as a warning with its install command and never blocks the other languages.

## Installation

kernbook runs on macOS 13 or later, on Apple Silicon and Intel.

### macOS with Homebrew

Recent Homebrew versions refuse third-party taps until they are trusted. Trust the cask once:

```sh
brew trust --cask miicalabs/tap/kernbook
```

Then install and update:

```sh
brew install --cask miicalabs/tap/kernbook
brew upgrade --cask kernbook   # later, to update
```

On Homebrew versions without `brew trust`, skip the trust command.

If kernbook was installed from the `.dmg`, Homebrew does not track it: `brew upgrade --cask kernbook` says it is not installed, and a plain `brew install --cask` stops on the existing app. Quit kernbook, then let Homebrew take over once:

```sh
brew install --cask --force miicalabs/tap/kernbook
```

Later upgrades then work with `brew upgrade --cask kernbook`.

Builds that are not notarized by Apple can be refused by Gatekeeper, or reported as damaged, after an install or an upgrade. The Homebrew cask clears the quarantine flag during install and upgrade. If Gatekeeper still refuses the app, clear it manually:

```sh
xattr -dr com.apple.quarantine /Applications/kernbook.app
```

### macOS with the `.dmg`

Download `kernbook_<version>_universal.dmg` from the [Releases](https://github.com/MiicaLabs/kernbook/releases) page and drag kernbook to Applications. Before the first launch, run:

```sh
xattr -dr com.apple.quarantine /Applications/kernbook.app
```

kernbook does not have a paid Apple Developer certificate yet, so releases are signed ad hoc and not notarized, and Gatekeeper blocks the first launch. The source is public, and every release from `1.0.0` on ships a `SHA256SUMS.txt` file: run `shasum -a 256 -c SHA256SUMS.txt --ignore-missing` next to the downloads to verify them.

On macOS 15 or later you can skip the command: try to open kernbook once, then click **Open Anyway** in **System Settings → Privacy & Security**.

### Linux (`x86_64`)

Each release attaches a `.deb` and an `.AppImage`, built by the release workflow. GitHub Actions (`ubuntu-latest`) checks on every Rust change that the Linux build compiles and the tests pass. Interactive desktop testing of WebKitGTK (rendering, focus, native dialogs) and D-Bus Secret Service on a real Linux desktop is still manual and has not been completed yet. Install a package with:

```sh
sudo apt install ./kernbook_<version>_amd64.deb
chmod +x kernbook_<version>_amd64.AppImage && ./kernbook_<version>_amd64.AppImage
```

Secrets are stored in the D-Bus Secret Service (GNOME Keyring or KWallet) and are never written to disk in plain text. Without an active Secret Service daemon, saving a secret fails and the Doctor view reports it. Rust cells link faster with `mold` or `lld` installed; Doctor reports which linker was found.

## Develop

```sh
pnpm install
pnpm dev   # runs `cargo tauri dev` in apps/desktop; needs `cargo install tauri-cli --version "^2"`
```

Frontend only: `pnpm dev:desktop`, then open `http://localhost:5173` (IPC calls fail outside the Tauri shell).

## Build and check

```sh
pnpm build   # cargo tauri build in apps/desktop
cargo check --workspace
pnpm typecheck
```

## Shortcuts

Shortcuts adapt dynamically to **`⌘` on macOS** and **`Ctrl` on Linux**.

| macOS | Linux | Action |
|-------|-------|--------|
| `⌘N` | `Ctrl+N` | New notebook (inline inside the open folder, or scratch notebook if none is open) |
| `⌘O` | `Ctrl+O` | Open notebook |
| `⌘S` | `Ctrl+S` | Save |
| `⇧⌘S` | `Ctrl+Shift+S` | Save As |
| `⌘P` | `Ctrl+P` | Command palette (commands and notebooks) |
| `⌘K` | `Ctrl+K` | Open Secrets |
| `⌘,` | `Ctrl+,` | Open Settings |
| `⇧⌘L` | `Ctrl+Shift+L` | Toggle light / dark |
| `⌘.` | `Ctrl+.` | Interrupt execution |
| `⇧↵` or `⌘↵` | `Shift+Enter` or `Ctrl+Enter` | Run the current code cell (inside its editor) |
| `⇧↵` or `Esc` | `Shift+Enter` or `Esc` | Leave edit mode of a note |
| `Esc` | `Esc` | Close the palette or a dialog |
| `⌘Q` or `⌘W` | `Ctrl+Q` or `Ctrl+W` | Quit / close: asks first and offers to save unsaved edits |

`⌘.` (`Ctrl+.`) interrupts the running cell without stopping the kernel. Python, Deno, and Go kernels keep their variables. The Rust (EvCxR) worker restarts after an interrupt, so Rust variables from earlier cells are lost; the cell output states this.

On macOS, only plain `⌘` chords (with `⇧` where listed) trigger shortcuts; `⌃` and `⌥` combinations are left to the system. The sidebar and Inspector have no shortcut. Quitting through the macOS Dock menu is not covered by the confirmation dialog.

## Status and roadmap

### Working on `main`

- **Markdown notebooks & workspace tree:** Plain `.md` files with New, Open, Open Folder, Save, and Save As. Clicking **New notebook** while a workspace folder is open creates the file inline inside that folder. The last folder and notebook reopen at launch, and Welcome lists the 10 most recent notebooks (removing deleted files automatically).
- **Rich Markdown notes (Tiptap 3):** Block-based editing with `/` slash commands, floating formatting bar, lazy mounting for large notebooks, and lossless **Rich ↔ Raw `.md`** toggling. Add note cells with `+ Notes`, and jump across headings from the Inspector Outline.
- **Five local runtimes:**
  - **Rust (EvCxR)** with `:dep` crate management from the Inspector (frontmatter-synced; removing a crate prompts a kernel restart because EvCxR cannot unload crates).
  - **Python (`ipykernel`)** managed via `uv`.
  - **TypeScript & JavaScript (`deno jupyter`)** sharing one kernel with `Deno.jupyter.display` rich outputs.
  - **Go (`gonb`)** where declarations/imports run directly and statements like `fmt.Println(x)` go below a `%%` line (`import "fmt"`, then `%%`, then `fmt.Println(x)`).
  - **SQL (embedded DuckDB)** running in-process and in-memory with persistent tables per session, virtualized tables capped at 500 rows, and `⌘.` / `Ctrl+.` query interruption.
  - Kernelspecs are discovered from `$JUPYTER_PATH`, `~/Library/Jupyter/kernels`, `/opt/homebrew/share/jupyter/kernels`, and `/usr/local/share/jupyter/kernels`.
- **Pinned cells & isolated background tasks:** Pin cells in **Shortcut** mode (runs on the notebook kernel) or **Background** mode (runs in an isolated `BackgroundTaskActor` for local servers and watchers in Rust, Python, TypeScript, JavaScript, and Go). Rust and Go use 2-phase build-then-run execution with automatic `localhost` port detection, a streaming log drawer, and Unix process-group (`setpgid`) cleanup leaving zero orphan processes on stop or quit.
- **Sandboxed rich outputs:** Native rendering for HTML (`DOMPurify` + empty `<iframe sandbox="">`), SVG (`blob:` image isolation), PNG, and structured JSON/tables under a strict `script-src 'self'` CSP.
- **Output caching & Inspector Variables:** The last run of each code cell (up to 512 KB) is cached in SQLite—never in `.md`—and restored on reopen with a `Cached` (`Cached · Edited`) badge. Inspector Variables lists DuckDB tables/views (`N cols · M rows`, never querying views), Python variables (`repr` capped at 120 chars with active secrets replaced by `[REDACTED]`), and Rust variable names/types without evaluating values.
- **Workspace Trust & Secret Isolation:** Workspace Trust is stored per folder in SQLite; every folder opens in Restricted Mode until trusted (covering all 5 runtimes, DuckDB local file reads, and background tasks). Trusted kernels receive Global and Workspace secrets as environment variables only (Workspace overrides Global; other folders' secrets are never injected). Revealing a secret requires Touch ID / OS authentication and auto-hides after 15 s.
- **Doctor & Settings:** Environment diagnostics with Auto-Configure for Rust/Python, Light/Dark/System themes, Reduce Motion, canvas width, and Workspace Trust controls.

### New in `v1.0.0`

- **Git & GitHub sync:** Status, commit, pull, push, and conflict abort on the open folder. Git runs with your own SSH keys or credential helper first. On an HTTPS authentication failure to `github.com` it tries the token from the `gh` CLI, then a token stored by the GitHub Device Flow sign-in (kept in the macOS Keychain or the Linux Secret Service, with no plain-text fallback). A token is only ever sent to `https://github.com`. The Device Flow needs a build made with a GitHub OAuth client id; without one, the other two methods still work.
- **Declarative `.kernbook` manifest:** An optional TOML file at the root of a folder (name, description, default language, ignored paths, runtime hints, sync settings). It is data only: it never runs anything, is rejected if it contains secret-looking keys, and never changes Workspace Trust. Settings has a form to edit it.
- **English and French UI, theme presets, redesigned Settings:** The UI language is a setting. Three theme presets (*Quiet Studio*, *Warm Paper*, *High Contrast*), and a searchable Settings with seven sections and a live code preview.
- **Update notice:** At startup, unless you turn it off in Settings, the app checks the GitHub Releases API for a newer stable version and shows a banner with the Homebrew command and a link to the release page. It downloads and installs nothing.
- **Release pipeline:** Tagged releases are built by GitHub Actions: a macOS universal `.dmg`, a Linux `.deb` and `.AppImage`, a `SHA256SUMS.txt`, and an automatic update of the Homebrew cask.

### Post-`v1.0` Roadmap

- **v1.2 — Programmable CLI, Local `stdio` MCP Bridge & Ergonomics:** `kernbook` CLI (`new`, `cell`, `run`, `search`, `doctor` with `--json` output and Workspace Trust enforcement), local `stdio` MCP server (`kernbook mcp`) for external agents, `⌘K` / `Ctrl+K` SQLite FTS5 full-text search, project toolchain auto-detection (`.venv`, `mise.toml`, `rust-toolchain.toml`, `go.mod`), per-cell execution metrics, and local file Watch mode.
- **v2.0 — Executable Runbooks & Connected Data:** Native HTTP/REST/GraphQL cells, Shell (`bash`/`zsh`) cells, declarative runbook parameters, external SQL connections (PostgreSQL, MySQL, SQLite with read-only guard), and a cross-language Arrow/DuckDB data bridge.
- **v2.5 — CI Verification, Remote Kernels & Ecosystem:** Headless `kernbook test` for CI documentation checks, remote/container Jupyter kernels (Docker, Nix, SSH), offline Mermaid diagrams, `.ipynb` import/export, standalone HTML/PDF report export, and Windows support.

## Contributing and licence

See [CONTRIBUTING.md](CONTRIBUTING.md). kernbook is dual-licensed under `MIT OR Apache-2.0`: [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.
