# Manual E2E validation

Checks a human runs in the real desktop app, for what automated tests cannot reach (Touch ID, the
Keychain, real kernels, window behaviour). Run the sections a change touches before marking its PR
ready, and tick the PR template's "Manual test" box with the scenario ids you ran.

## How to use this file

- **One section per feature**, added in the same PR as the feature. Ids are `<AREA>-<n>` and never reused.
- A scenario has **steps** and an **expected** result, written so someone who did not write the code can run it.
- Record each run in the PR description: `SEC-1..SEC-9 pass on macOS 15, Touch ID Mac`. A failure gets an issue, not an edit to the expected text.
- Fix a wrong scenario in the PR that changes the behaviour it describes.

## Setup

```bash
git switch <branch>
pnpm install --frozen-lockfile
cd apps/desktop && cargo tauri dev
```

- Run the real app. `pnpm dev:desktop` alone starts Vite with the mock transport: no Keychain, no Touch ID, no kernels.
- Prerequisites: macOS, the `rust` kernelspec in `~/Library/Jupyter/kernels` (Doctor must show EvCxR as OK).
- Use a scratch folder (`mkdir -p ~/kb-e2e`) as the workspace, never a folder with real work.
- Clean up when done: delete the `KB_*` test secrets from the Secrets view, then `rm -rf ~/kb-e2e`.
- To test the bundled app instead of dev mode (window focus and system prompts can differ): `cd apps/desktop && cargo tauri build --bundles app`.

Test secrets use the `KB_` prefix and fake values (`hello-123`), so they are easy to find and remove.

---

## Secrets (Keychain, injection, Touch ID)

Setup: open `~/kb-e2e`, create a notebook with a Rust cell `std::env::var("KB_TEST")`, and stay in Restricted Mode until a scenario says to trust.

| Id | Steps | Expected |
|----|-------|----------|
| SEC-1 Create | Secrets view, scope Workspace, `+ New Secret`, key `kb_test`, value `hello-123`, save. | Toast "Secret stored in the macOS Keychain". Row `KB_TEST` (uppercased) shows `••••••••••••-123` and "Never used". The value appears nowhere on screen. |
| SEC-2 Reveal | Click `Reveal (Touch ID)` on `KB_TEST`, authenticate. | The button reads "Authenticating…" and is disabled while the system prompt is up. After success the row shows `hello-123` and the button reads "Hide". |
| SEC-3 Reveal cancelled | Click Reveal, then cancel the prompt. | Toast "Authentication cancelled". The value stays masked. No crash, the button is usable again. |
| SEC-4 Password fallback | Close the lid with an external display, or use a Mac without Touch ID, then Reveal. | The prompt offers the macOS session password and a correct one reveals the value. |
| SEC-5 Auto-hide | Reveal, wait. Reveal again and switch to another view, then come back. | The value is masked after ~15 s. After a view change it is masked on return. |
| SEC-6 Restricted Mode | With the workspace untrusted, start the `rust` kernel from Runtimes. | No Keychain prompt. "Last used" stays "Never used". Running a cell is refused ("Restricted Mode"). |
| SEC-7 Injection | Trust the workspace, run `std::env::var("KB_TEST")`. | Result `Ok("hello-123")`. The secret's row now reads "Used … ago" (hover shows the exact date and time). |
| SEC-8 Priority | Add a Global `KB_TEST` = `global-value`, then restart the kernel and run the cell. | Still `hello-123` (Workspace wins). Delete the Workspace one, restart: now `global-value`. |
| SEC-9 Restart banner | Kernel running, edit or delete a secret in the Secrets view. | An amber banner "Secrets changed…" with `Restart Kernel` appears. Clicking it restarts the kernel, the banner disappears and the cell shows the new value. Stopping or restarting from Runtimes also clears it. The banner never appears with no kernel running. |
| SEC-10 No leak | `grep -r hello-123 ~/kb-e2e`, `sqlite3 "$HOME/Library/Application Support/<app id>/kernbook.db" "select * from secrets_meta"`, export the Doctor report and grep it. | No match anywhere. `secrets_meta` holds only scope, key, masked hint and a Unix time. The app's terminal output has no value either. |

The `<app id>` folder is the identifier in `apps/desktop/src-tauri/tauri.conf.json`.

---

## Core smoke (run on any release candidate)

| Id | Steps | Expected |
|----|-------|----------|
| CORE-1 Restricted by default | Open a folder never trusted before. | Amber "Restricted Mode" banner, cells do not run. |
| CORE-2 Trust | Click `Trust Workspace`, run a Rust cell `1 + 1`. | Banner gone, result `2`. Trust survives a relaunch. |
| CORE-3 Output cache | Run a cell, quit and relaunch, reopen the notebook. | The last output is restored; editing the cell marks it stale. |
| CORE-4 Recents | Open a few notebooks, go to Welcome. | The most recent ones are listed (at most 10), latest first. `×` removes an entry. |
| CORE-5 Doctor | Open Doctor. | Checks run, no secret value in the exported report. |

---

## Template for a new feature

```markdown
## <Feature name>

Setup: <what to open, which data to prepare, which mode (trusted or restricted)>.

| Id | Steps | Expected |
|----|-------|----------|
| <AREA>-1 <short name> | <exact clicks and inputs> | <what is visible, which files or rows change> |
```

Cover for each feature: the happy path, a cancelled or failed path, Restricted Mode, what must **not**
leak or persist, and the state after a relaunch.
