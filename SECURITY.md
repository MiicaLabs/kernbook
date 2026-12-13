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
  A folder is never trusted by default: trust is only written by an explicit user action. Trusting
  a broad folder (`$HOME`, its Downloads, Desktop or Documents, `/tmp`, `/Users`, `/`) is refused
  by the host until the UI sends a second confirmation, shown as a warning dialog.
- **Trusted code is your code.** Once a folder is trusted, cells run as child processes with your
  user's privileges, with no further sandbox. Only trust folders you would run scripts from.
- **Secrets.** Secrets are stored in the macOS Keychain. They are never written to `.md` notebooks
  or to SQLite, which keeps only the key name, a masked hint and the last injection time.
  `Workspace` secrets belong to one folder (the Keychain service and the SQLite scope carry a hash of
  its canonical path): another folder neither lists nor receives them, and `Global` secrets are shared.
  A kernel started in a trusted workspace receives the `Global` secrets and those of its folder as
  environment variables, so trusted code can read them; in Restricted Mode nothing is read from the
  Keychain. Revoking trust, or opening another folder while a kernel holds secrets, stops that kernel.
  Revealing a value in the UI requires Touch ID or the macOS session password (`LocalAuthentication`)
  on every click: there is no reuse window, and the check fails closed. If `LocalAuthentication`
  cannot be evaluated, is cancelled or returns anything but an explicit success, the Keychain is
  never read and the value is not returned. Each click builds a new `LocalAuthentication` context, so an
  earlier success is never reused, and no code path returns a value without that check. That the system
  sheet shows in the packaged app is checked by hand (`docs/manual-e2e.md`, SEC-21).
  The output cache (SQLite `cell_output_cache`) can hold anything a cell prints, so a run is not
  cached when its text contains a secret value, in the clear or as a standard or URL-safe Base64
  (padded or not), percent-encoded or hex copy (secrets under 4 characters are ignored, and encoded
  forms are only looked for in secrets of 8 or more). The values searched are those of the `Global`
  secrets and the open folder's, plus the ones injected when the running kernel started, so a secret
  edited, deleted or unreadable since then is still caught. The check fails closed: if the Keychain
  cannot return even one of these secrets, or the workspace is in Restricted Mode, nothing is cached.
  Not detected: arbitrary transformations (reversal, splitting, encryption, ROT13, line-wrapped
  Base64) and hashes, which cannot be matched back to a value. Treat anything a cell prints as
  readable by whoever can read the database.
  Saving or deleting a secret also purges the cached outputs it may have reached: all notebooks for a
  `Global` secret, those under the open folder for a `Workspace` one.
  Values read from the Keychain are wiped from kernbook's memory once the kernel is spawned or the
  value is sent to the UI. The copies the OS and the standard library keep for the child process
  environment, and the kernel's own memory, are out of reach.
- **Secret names and deletions.** A secret name must match `^[A-Za-z_][A-Za-z0-9_]*$` (checked in the
  UI and again by the host), because it becomes an environment variable. Deleting a secret or a cell
  with content asks for confirmation first.
- **Auto-Configure.** Configure in the Doctor only runs a fixed allowlist of steps, each tied to a
  language: Xcode Command Line Tools, the Rust toolchain (`rustup-install`), `rust-src` and the
  registration of the Rust kernel, and for Python the Python environment and its registration. The UI
  sends step ids, not commands or URLs, and unknown ids are rejected. No step starts a shell
  (`sh -c` and `curl | sh` are never used): programs run directly with fixed arguments.
  Everything stays in the user's scope. No step asks for administrator rights or writes outside
  the home folder, and none edits a shell profile (`rustup-init` runs with `--no-modify-path`).
  The app writes its own files under `~/Library/Application Support/dev.kernbook.app/`: `python/`
  (a virtual environment, the Python interpreter `uv` downloads and its cache),
  `kernels/` (the kernelspecs kernbook registers, searched after the standard Jupyter folders; nothing
  is written to `~/Library/Jupyter/kernels`), and a short-lived `tmp/`.
- **Bundled tools.** `uv` and `evcxr_jupyter` ship inside the app bundle (Tauri `externalBin`), so they
  are signed and notarized with it and nothing downloads or compiles them on the user's machine. The
  kernelspec of the Rust kernel points at the copy in the bundle; when the app moves, Doctor shows it as
  not registered and Configure rewrites it. `scripts/fetch-sidecars.sh` pins a version and a SHA-256 per
  CPU architecture for `uv` and for the Apple silicon build of `evcxr_jupyter`. evcxr publishes no Intel
  macOS build, so the script compiles that one from the pinned crate version with `cargo install --locked`.
- **Downloads.** One file is fetched at setup, from the host process (the webview's content security
  policy is unchanged): `rustup-init` from `static.rust-lang.org`, HTTPS only and pinned to a version and
  a SHA-256 per CPU architecture in the code. A file is kept only when its digest matches: the digest is
  logged, a mismatch deletes the file and stops the run, and a cancelled download leaves nothing behind.
  `uv` then downloads a standalone Python itself (its own checksum verification) into the app's folder.
  Updating a pinned version is a code change.
  Run steps are cancellable: Cancel stops the running process or download and ends the run.
- **Desktop shell.** The Tauri shell keeps business logic out of `src-tauri` and uses per-window
  capabilities (least privilege) with a strict content security policy.

## Supported versions

kernbook is pre-1.0: only the latest commit on `main` receives fixes.
