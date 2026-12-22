# Changelog

All notable changes to kernbook are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions numbered `0.x.y-beta.n` come before
the stable `1.0.0`.

## [Unreleased]

## [0.2.0] - 2026-12-22

Polyglot dependencies, notebook revisions and a shared design kit.

### Added

- Packages panel for Rust, Python, TypeScript, JavaScript and Go. Each notebook keeps its own package
  folder under the app data directory. Advanced options explain features, extras and registries, and
  preview the install command.
- Local revision history for each notebook: save summaries, restore, rename, branching history, a
  Versions page and an Inspector history tab with a timeline and word-level diff.
- Versions, Get updates and Publish replace the Git panel.
- A design kit over the shadcn primitives, with a type scale, surface, density, active-border and
  code-font tokens. Each notification kind has its own look.
- Hygiene gates reject visual values outside the primitives and kit, enforce one concern per file and
  cap UI source files at 300 lines.

### Changed

- Package environments reach kernels and background tasks, and install status is reported in the UI.
- Workspace, settings, packages, revisions, secrets and shell UI files are split by concern.
- The Inspector history tab is named Versions in English and French.

### Fixed

- SQL and kernel state reset when switching notebooks.
- Cell output errors keep their styling, the insert-row divider is removed, and the confirm dialog header
  aligns with its icon.
- The status bar names Deno and GoNB kernels correctly.
- The kernel restart state lives in the shell so the stale-kernel alert stays disabled during a restart.

### Security

- Remote package registries require HTTPS. Plain HTTP is allowed only on loopback hosts, and userinfo is
  rejected.
- Package installs use fixed commands without a shell and never run lifecycle scripts. Deno lifecycle
  scripts stay off and are covered by an explicit test.

## [0.1.1] - 2026-12-20

First stable release: five languages, Linux builds, Git sync and a new notes editor.

### Added

- Five local runtimes in one plain `.md` file: Rust (evcxr), Python (ipykernel through `uv`), SQL on an
  embedded DuckDB, TypeScript and JavaScript (Deno), and Go (gonb).
- Auto-Configure on macOS for Rust, Python, Deno and Go, with every download checked against a pinned SHA-256.
  On Linux, the Doctor shows the command to run for anything missing.
- Notes edited as blocks: `/` slash menu, formatting bubble, tables, checklists and callouts. Rich, Split and
  Raw modes all save the same Markdown.
- Sandboxed HTML and SVG outputs, background tasks with a pinned bar and live logs, and an Inspector with
  Variables, Crates and Outline.
- Git sync: commit, push and pull from the app, with conflict detection and **Abort sync**. Sign in with SSH,
  the `gh` CLI or GitHub's device flow.
- Linux x86_64 builds (`.deb` and `.AppImage`), with secrets in the Secret Service and `Ctrl` shortcuts.
- Four themes (Miica Obsidian, Quiet Studio, Warm Paper, High Contrast) in Auto, Light and Dark; English and
  French interface; a five-step welcome tour you can replay from Settings.
- Find and replace across cells, favorites, a workspace folder tree, cell reordering and auto-save in trusted
  workspaces.

### Changed

- The window stays hidden until the interface has painted, so the app no longer flashes on start.
- A cell keeps its latest 50,000 output lines.
- Runtimes, Doctor, Settings and onboarding were redesigned.

### Fixed

- A kernel can no longer be restarted in Restricted Mode, and trust is checked again before a task starts.
- Stopping a kernel also stops its helper processes, and a stuck kernel no longer blocks closing the app.
- The content security policy blocks plugins, base URLs and form posts.
- A crafted Git username can no longer unlock the GitHub token for another host.
- A secret cut short in a variable preview no longer shows its first characters.
- An unclosed code fence stays as note text and survives a save.

### Platform notes

- macOS 13 or later, as a universal binary. Install with `brew install --cask miicalabs/tap/kernbook` or the
  `.dmg`. Builds that are not notarized need `xattr -dr com.apple.quarantine /Applications/kernbook.app` once.
- Linux x86_64: `sudo apt install ./kernbook_0.1.1_amd64.deb`, or make the `.AppImage` executable and run it.
  Check downloads against `SHA256SUMS.txt`.
- The app identifier is now `miica.kernbook.app`, so settings, recent folders and trusted folders from the beta
  start fresh. Secrets are kept.

## [0.1.0-beta.1] - 2026-12-13

First public beta.

### Added

- Markdown notebooks that mix Notes, embedded SQL, Python and Rust cells in one file.
- An interactive `welcome.md` guide that opens in the app.
- Environment Doctor, with a Configure button per language. Configure sets up Python and Rust without a
  terminal and without administrator rights, in the user's scope. Each item shows its own steps, progress
  and log inline, and every download is checked against a pinned SHA-256.
- `uv` and `evcxr_jupyter` ship inside the app, so the Rust kernel is not compiled on the user's machine.
- Secrets manager backed by the macOS Keychain.
- Workspace Trust, so a notebook from an untrusted folder does not run code until it is trusted.
- Runtimes view, Inspector and keyboard shortcuts.

### Known beta notes

- Requires macOS 13 or later. The release is a universal binary for Intel and Apple silicon.
- The first Rust setup opens Apple's installer when the Xcode Command Line Tools are missing, then
  continues by itself once they are installed.
- SQL, Python and Rust cells run; Notes cells are Markdown.
- This beta is not signed or notarized, so macOS Gatekeeper blocks the first launch. Open System Settings,
  then Privacy & Security, and click **Open Anyway** next to kernbook, or run
  `xattr -dr com.apple.quarantine /Applications/kernbook.app`.

[Unreleased]: https://github.com/MiicaLabs/kernbook/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/MiicaLabs/kernbook/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/MiicaLabs/kernbook/compare/v0.1.0-beta.1...v0.1.1
[0.1.0-beta.1]: https://github.com/MiicaLabs/kernbook/releases/tag/v0.1.0-beta.1
