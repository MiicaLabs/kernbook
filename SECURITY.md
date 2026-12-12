# Security policy

## Reporting a vulnerability

Please do not open a public issue. Report privately through
[GitHub Security Advisories](https://github.com/MiicaLabs/kernbook/security/advisories/new).

Include the kernbook version, your macOS version, and steps to reproduce. We will acknowledge the
report and keep you informed until a fix ships.

## Security model

kernbook runs code that lives in notebooks, so its defaults are conservative.

- **Workspace Trust.** Every folder opens in Restricted Mode: cells do not run until you trust the
  folder. Trust is stored per folder (canonical path) in the local SQLite database and can be
  revoked. Without a saved folder the app opens on Welcome and never on `$HOME`.
- **Trusted code is your code.** Once a folder is trusted, cells run as child processes with your
  user's privileges, with no further sandbox. Only trust folders you would run scripts from.
- **Secrets.** Secrets are stored in the macOS Keychain. They are never written to `.md` notebooks
  or to SQLite, which keeps only the key name, a masked hint and the last injection time.
  A kernel started in a trusted workspace receives them as environment variables, so trusted code
  can read them; in Restricted Mode nothing is read from the Keychain. Revealing a value in the UI
  requires Touch ID or the macOS session password (`LocalAuthentication`).
- **Auto-Configure.** The Doctor's Auto-Configure only runs a fixed allowlist of steps
  (Xcode Command Line Tools, `rust-src`, EvCxR install and registration). The UI sends step ids,
  not commands, and unknown ids are rejected. There is no arbitrary shell execution.
- **Desktop shell.** The Tauri shell keeps business logic out of `src-tauri` and uses per-window
  capabilities (least privilege) with a strict content security policy.

## Supported versions

kernbook is pre-1.0: only the latest commit on `main` receives fixes.
