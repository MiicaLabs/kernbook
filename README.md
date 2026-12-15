<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockups/lockup-horizontal-dark.svg">
    <img src="assets/brand/lockups/lockup-horizontal-light.svg" alt="kernbook" height="136">
  </picture>
</p>

<p align="center"><strong>A native, local, polyglot notebook for plain Markdown.</strong></p>

**kernbook** is a native desktop app for notebooks stored as plain Markdown (`.md`). It talks to the open Jupyter protocol over ZeroMQ and to embedded engines, so any language with a Jupyter kernel can run in a cell.

**kernbook runs Rust (EvCxR), Python (ipykernel), SQL (embedded DuckDB), TypeScript and JavaScript (Deno) and Go (gonb).** It targets macOS and builds for Linux. The roadmap adds any other Jupyter kernel (Julia, R…) and Windows.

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
| `assets/brand` | Visual identity "Les Feuillets Polyglottes": OS icons, marks, lockups, tray icons, DMG and NSIS installer art, web favicons and social previews. |

Secrets live in the Keychain, never in notebooks.

## Requirements

- macOS, or Linux x86_64 (Windows is on the roadmap)
- Node 22+ and [pnpm](https://pnpm.io) (a single root workspace)
- Rust (stable) and the [Tauri v2 prerequisites](https://tauri.app/start/prerequisites/)
- Kernels, all optional:
  - Rust: `evcxr_jupyter` (bundled with the app; it still needs a Rust toolchain)
  - Python: `ipykernel` (installed in an app-managed environment by `uv`, also bundled)
  - TypeScript and JavaScript: [Deno](https://deno.com) 1.37 or newer (`brew install deno`), which provides `deno jupyter`. TypeScript and JavaScript cells share one kernel.
  - Go: `go`, plus the `gonb` kernel and the `goimports` and `gopls` tools it uses. The Doctor shows the install commands: `brew install go`, then `go install github.com/janpfeifer/gonb@latest`, `go install golang.org/x/tools/cmd/goimports@latest` and `go install golang.org/x/tools/gopls@latest`.
  - Other Jupyter kernels (Julia, R…): roadmap

The Doctor view reports what is missing, and Configure sets up Python and Rust from the app (`rustup`, `rust-src`, the Rust and Python kernels, Xcode Command Line Tools). Deno and Go are not set up by the app: a missing one shows as a warning with its install command and never blocks the other languages.

## Installation

kernbook runs on macOS 13 or later, on Apple silicon and Intel.

### macOS with Homebrew

```sh
brew install --cask miicalabs/tap/kernbook
xattr -cr /Applications/kernbook.app
```

Homebrew no longer accepts `--no-quarantine`, so the second command clears the quarantine flag once the install is done.

### macOS with the .dmg

Download `kernbook_<version>_universal.dmg` from the [Releases](https://github.com/MiicaLabs/kernbook/releases) page and drag kernbook to Applications. Before the first launch, run:

```sh
xattr -cr /Applications/kernbook.app
```

kernbook does not have a paid Apple Developer certificate yet, so Gatekeeper blocks the first launch. The source is public, and every release after `0.1.0-beta.1` ships a `SHA256SUMS` file: run `shasum -a 256 -c SHA256SUMS --ignore-missing` next to the download to check it.

On macOS 15 or later you can skip the command: try to open kernbook once, then click **Open Anyway** next to it in System Settings, Privacy & Security.

### Linux (x86_64)

GitHub Actions (`ubuntu-latest`) checks that the Linux build compiles, that the tests pass and that the `.deb` and `.AppImage` packages bundle. Interactive checks of WebKitGTK (rendering, focus, system dialogs) and of the D-Bus Secret Service on a real Linux desktop are still manual and have not been done. No Linux package is attached to a release yet. Once one is, the packages install like this:

```sh
sudo apt install ./kernbook_<version>_amd64.deb
chmod +x kernbook_<version>_amd64.AppImage && ./kernbook_<version>_amd64.AppImage
```

Secrets are stored in the Secret Service (GNOME Keyring or KWallet) and are never written to disk in plain text. Without one running, saving a secret fails and the Doctor view says so. Rust cells link faster with `mold` or `lld` installed; the Doctor view shows which linker was found.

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

| Keys | Action |
|------|--------|
| ⌘N | New notebook |
| ⌘O | Open notebook |
| ⌘S | Save |
| ⇧⌘S | Save As |
| ⌘P | Command palette (commands and notebooks) |
| ⌘K | Open Secrets |
| ⌘, | Open Settings |
| ⇧⌘L | Toggle light / dark |
| ⌘. | Interrupt execution |
| ⇧↵ or ⌘↵ | Run the current code cell (inside its editor) |
| ⇧↵ or Esc | Leave the edit mode of a note |
| Esc | Close the palette or a dialog |
| ⌘Q or ⌘W | Quit: always asks first, and offers to save unsaved edits |

⌘. interrupts the running cell without stopping the kernel. A Python, Deno or Go kernel keeps its variables. The Rust (EvCxR) worker restarts after an interrupt, so Rust variables from earlier cells are lost; the cell output says so.

Only a plain ⌘ chord (with ⇧ where listed) triggers a shortcut; ⌃ and ⌥ combinations are left to the system. The sidebar and the Inspector have no shortcut. Quitting through the Dock menu is not covered by the confirmation.

## Status and roadmap

### Working (v1)

- Notebooks are `.md` files: New, Open, Open Folder, Save, Save As. The last folder and notebook reopen at launch, and closing the window with unsaved edits asks first.
- Cells run on a Rust (EvCxR), Python (ipykernel), Deno (TypeScript and JavaScript) or gonb (Go) kernel, one kernel at a time. Kernelspecs are found in `$JUPYTER_PATH`, `~/Library/Jupyter/kernels`, `/opt/homebrew/share/jupyter/kernels` and `/usr/local/share/jupyter/kernels`. Run, Run All, interrupt, restart and stop work.
- TypeScript and JavaScript cells run on `deno jupyter`, with state shared between cells and `Deno.jupyter.display` for rich output. Go cells run on `gonb`: a cell that declares variables or imports runs as written, but a statement such as `fmt.Println(x)` needs a line holding `%%` above it (`import "fmt"`, then `%%`, then `fmt.Println(x)`). `⌘.` interrupts a busy Deno or Go cell and leaves the kernel running. Pinned background cells also run in TypeScript, JavaScript and Go: Deno runs the cell as a script, and Go builds it, then runs the binary. Both need a trusted folder, like every other language.
- SQL cells run on an embedded DuckDB (in-process, in-memory). Tables persist between cells until Reset in Runtimes, a restart or a folder change. Results show as a table capped at 500 rows, and `⌘.` interrupts a query. DuckDB can read local files, so SQL follows the same Workspace Trust rule as code.
- The last run of each code cell is cached in SQLite, never in the `.md` file, and comes back when the notebook is reopened with a `Cached` badge (`Cached · Edited` once the code changed). A run whose output exceeds 512 KB is not cached. `Clear` on a cell also drops its cached run.
- Welcome lists the 10 most recent notebooks (opened or saved). Click one to open it with its folder, or `×` on hover to drop it from the list. Files deleted from the disk disappear from it.
- Notes cells hold Markdown, rendered as a preview and edited in place (double-click, `⇧↵` to leave). Add them with `+ Notes` in the insert bar next to `+ Code` and `+ SQL`. The Inspector Outline lists their headings.
- Crates listed in the notebook frontmatter are loaded with `:dep` before a Rust kernel runs a cell. Add one as `name` or `name@version` from the Inspector; errors show in the UI. Removing a crate asks for a kernel restart, because EvCxR cannot unload crates.
- Workspace Trust is kept per folder in SQLite. Every folder starts in Restricted Mode (cells do not run) until you trust it. Without a saved folder the app opens on Welcome, never on `$HOME`.
- Settings: theme, Reduce Motion, canvas width, execution counters and Workspace Trust. They are saved and restored at launch.
- Doctor checks the environment, Auto-Configure repairs it, and secrets live in the Keychain.
- The Inspector Variables tab lists the DuckDB tables and views (`N cols · M rows`, or `N cols · view`: a view is never queried), the Python variables (name, type, a `repr` cut at 120 characters, with any active secret value replaced by `[REDACTED]`; modules and imported functions or classes are left out) and the Rust variables (name and type only: a value is never evaluated). It refreshes after each successful run, after Reset SQL, Restart, Stop or a folder change, and with `Refresh`. A kernel that is running a cell is skipped, never interrupted, and listing does not count as a run.
- A kernel started in a trusted workspace receives the Global secrets and those of its own folder as environment variables (a Workspace secret overrides a Global one of the same name; another folder's secrets are never listed or injected); Restricted Mode injects none, and revoking trust stops the kernel. Each secret shows when it was last injected. After a secret changes, restart the running kernel to apply it. Reveal asks for Touch ID or your Mac password and hides the value after 15 s.

### Roadmap

- `.ipynb` import and export
- Windows, and interactive testing on a real Linux desktop
- More kernels: Julia, R and any Jupyter kernel

## Contributing and licence

See [CONTRIBUTING.md](CONTRIBUTING.md). kernbook is dual-licensed under `MIT OR Apache-2.0`: [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.
