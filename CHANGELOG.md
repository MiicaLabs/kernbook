# Changelog

All notable changes to kernbook are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions numbered `0.x.y-beta.n` come before
the stable `1.0.0`.

## [Unreleased]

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

[Unreleased]: https://github.com/MiicaLabs/kernbook/compare/v0.1.0-beta.1...HEAD
[0.1.0-beta.1]: https://github.com/MiicaLabs/kernbook/releases/tag/v0.1.0-beta.1
