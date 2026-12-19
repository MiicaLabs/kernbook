# Manual E2E validation

Checks a human runs in the real desktop app, for what automated tests cannot reach (Touch ID, the
Keychain, real kernels, window behaviour, the native file dialogs). Run the sections a change touches
before marking its PR ready, and list the scenario ids you ran in the PR's "Manual test" box.
Before a release, run everything.

## How to use this file

- **One section per feature**, added in the same PR as the feature. Ids are `<AREA>-<n>` and never reused.
- A scenario has **steps** and an **expected** result, written so someone who did not write the code can run it.
- Record each run in the PR description: `SEC-1..SEC-10 pass on macOS 15, Touch ID Mac`. A failure gets an issue, not an edit to the expected text.
- A scenario that turns out wrong is fixed in the PR that changes the behaviour it describes.
- Statements about behaviour come from the README and the code. If a scenario fails on `main`, check whether the scenario or the app is wrong before filing.

## Setup

```bash
git switch <branch>
pnpm install --frozen-lockfile
cd apps/desktop && cargo tauri dev     # needs `cargo install tauri-cli --version "^2"`
```

- Run the real app. `pnpm dev:desktop` alone is Vite with the mock transport: no Keychain, no Touch ID, no kernels, no files.
- Prerequisites: macOS; the `rust` kernelspec (`evcxr_jupyter`) in `~/Library/Jupyter/kernels`; for the Python scenarios, `ipykernel` registered as `python3`.
- Use a scratch folder as the workspace, never a folder with real work: `mkdir -p ~/kb-e2e`.
- Test secrets use the `KB_` prefix and fake values (`hello-123`), so they are easy to find and remove.
- Clean up when done: delete the `KB_*` secrets in the Secrets view, then `rm -rf ~/kb-e2e`.
- To test the bundled app instead of dev mode (window focus and system prompts can differ): `cd apps/desktop && cargo tauri build --bundles app`.
- To start from a blank state, quit the app and delete the app data folder named after the identifier in `apps/desktop/src-tauri/tauri.conf.json` (`dev.kernbook.app`) under `~/Library/Application Support/`. This forgets trust, recents, cached outputs and preferences.

Unless a scenario says otherwise, "the workspace" is `~/kb-e2e` with a notebook saved in it, and the workspace is **trusted**.

---

## ONB — First launch and Home

Start each scenario from a blank state (see Setup), except where it says otherwise.

| Id | Steps | Expected |
|----|-------|----------|
| ONB-1 First launch | Launch the app. | A bare window with the kernbook mark, then "Welcome to kernbook". Neither Home, the file list nor the status bar shows first. |
| ONB-2 Languages | Read the language strip. | Notes, SQL, Python and Rust appear in that order with the same pill style, with no version badge and no check button. No pill reads "Optional" and no text names an engine. A missing tool reads `Not detected` with a filled `Configure` button next to it; the caption says the list is a starting set. |
| ONB-3 Environment | Install a missing tool in a terminal, then click back into the app window. | The pills read `Checking…`, then settle on `Ready` or `Not detected` without any button. With nothing installed, `Continue` is still enabled. |
| ONB-4 Configure | With Python or Rust missing, click its `Configure`. | Doctor opens and each item of that language that needs work gets its own drawer with its own steps and log (`rustc`: `Install the Rust toolchain`; `rust-src component`: `Add rust-src`; `evcxr_jupyter`: `Register the Rust kernel`), the ones not started yet reading `Queued`; only that language is configured (no Rust tools for Python, no Python for Rust). The pill reads `Configuring…`, then `Ready` once the checks pass, back on the onboarding screen. |
| ONB-4b Setup stopped | Make an Auto-Configure step fail (for example the `rustup-init` download, offline), then `Configure` on Rust. | The pill goes back to `Not detected` and an alert under the languages reads "Rust setup stopped on an error." with the last log line and `Open Doctor`, which opens Doctor with the full log. Cancelling the run shows "Rust setup was cancelled." |
| ONB-5 Starter workspace | Keep "Create Starter Workspace" with the trust switch on, `Continue`. | `~/Documents/Kernbook/welcome.md` opens, the folder is Trusted and the banner is absent. `welcome.md` opens as a guide with numbered sections, and the shortcuts and Settings → Storage it names match the app. |
| ONB-5a Guide walkthrough | In the opened `welcome.md`, run the cells top to bottom (or `Run All`). | SQL: the table is created (empty result), 5 rows are inserted, the totals query returns 3 rows, and the Inspector lists `sales`. Python: `5 readings`, then `Average: 20.9`. Rust: the same two lines. Running the Python or Rust step 2 alone after a restart reports the missing variable. |
| ONB-6 Starter never overwrites | Edit and save `welcome.md`, run ONB-5 again from a blank profile. | The file keeps your edit. The folder already existed, so it opens as Restricted even with the switch on, and a toast says so. |
| ONB-7 Existing folder | Pick "Open Existing Folder", `Continue`, choose a folder. | The folder opens as Restricted, with no trust option on this screen, then Home shows. A broad folder still asks a second confirmation when trusted later. |
| ONB-8 Once only | Complete ONB-5, quit, relaunch. | No setup screen: the notebook reopens, or Home shows if none was open. |
| ONB-9 Left without Continue | Quit on the setup screen, relaunch. | The setup screen shows again. |
| ONB-10 Update | Start from a profile with a remembered folder or recent notebooks but no onboarding flag (a build from before this feature). | No setup screen; Home or the reopened notebook shows. |
| ONB-11 Reopen | Press `⌘P` and run "Show Welcome Setup". | The setup screen shows. Quit and relaunch: it does not come back by itself. |
| ONB-12 Home | Relaunch with no notebook open. | "Pick up where you left off": recent workspaces on the left, quick actions (New Notebook, Open Notebook…, Open Starter Notebook) with their shortcuts on the right, and a hint for `⌘P`. |
| ONB-12a Home, no starter | Delete `welcome.md` from the default folder (Settings → Storage), relaunch with no notebook open. | The quick action reads "Create Starter Notebook". Clicking it writes `welcome.md` there and opens it; the folder stays Restricted unless it is already Trusted. |
| ONB-13 Environment notice | Break a Rust check (for example hide `rustc` from `PATH`), relaunch. | An amber notice with `Check Environment` appears on Home, and nowhere when every check passes. |
| ONB-14 Reduced motion | Repeat ONB-1 and ONB-12 with the OS "Reduce motion" setting, then with the in-app setting. | The reveal and the row transitions are instant. |
| ONB-15 Themes and width | Repeat ONB-1 and ONB-12 in light and dark, at 1280px and at 900px. | No overlap in the titlebar, no horizontal scroll, the cards stack at narrow width. |
| ONB-16 Quiet chrome | On "Welcome to kernbook", look at the titlebar and the left edge. | No sidebar, no sidebar toggle and no search field; the kernbook mark and the theme toggle remain. `⌘P` still opens the palette. Leaving the screen brings the sidebar back. |

## NB — Notebooks and files

| Id | Steps | Expected |
|----|-------|----------|
| NB-1 Fresh start | Blank state, launch the app. | The "Welcome to kernbook" screen opens (see ONB), never a `$HOME` listing and never Home for a frame first. No folder is open. |
| NB-2 New notebook | `⌘N` (or `New Notebook` on Welcome). | An "Untitled" notebook opens, shown as "Unsaved". |
| NB-3 Save | `⌘S` on the new notebook, pick `~/kb-e2e`, name it `one` (no extension). | A save dialog appears. The file is `one.md` (extension added). Toast "Saved one.md", the header reads "Saved", the sidebar lists it. |
| NB-4 Edit and save | Add a Rust cell with `1 + 1`, header reads "Unsaved", `⌘S`. | Header goes back to "Saved". `cat ~/kb-e2e/one.md` shows plain Markdown with the cell, no output and no secret. |
| NB-5 Save As | `⌘⇧S`, save as `two.md`. | A second file is created, the open notebook is now `two`. `one.md` is untouched. |
| NB-6 Open notebook | `⌘O`, pick `one.md`. | It opens with its cells. Opening a `.ipynb` is refused with "only .md notebooks can be opened for now". |
| NB-7 Open folder | Use `Open folder` in the sidebar, pick `~/kb-e2e`. | The sidebar lists the folder's `.md` notebooks, sorted. Clicking one opens it. |
| NB-8 Discard prompt | Edit a notebook without saving, then open another one. | "Discard unsaved changes?" with `Keep editing` and `Discard`, and no `×` in the corner. `Keep editing` and `Esc` keep the edits; `Discard` opens the other notebook. |
| NB-9 Quit prompt | Edit without saving, close the window. | "Save before quitting?" with `Cancel`, `Quit without saving`, `Save and quit`. Each does what it says, with no `×` in the corner and `Esc` acting as `Cancel`. With no edits it asks "Quit kernbook?" with `Cancel` and `Quit`, and the text names no kernels. |
| NB-10 Reopen at launch | Quit with a saved notebook open, relaunch. | The same folder and notebook reopen. |
| NB-11 Close notebook | Close the open notebook from its sidebar row, quit, relaunch. | It does not reopen at launch (Welcome shows instead). |
| NB-12 Deleted file | Quit, delete the notebook that was open, relaunch. | The app starts on Welcome without an error. |
| NB-13 Draft and folders | `⌘N`, then `Open folder` and pick another folder. | The draft is closed (after a discard prompt if edited); the sidebar lists only files from the new folder. |
| NB-14 Clean frontmatter | Save a notebook with no crates and `head` the file. | The frontmatter has `kernelspec:` and no `kernbook:` key. |
| NB-15 External changes | With `~/kb-e2e` open and `one.md` edited but unsaved, in a terminal run `echo '# x' > ~/kb-e2e/ext.md`, then `mv ~/kb-e2e/ext.md ~/kb-e2e/ext2.md`, then `rm ~/kb-e2e/ext2.md`. Also create `~/kb-e2e/.git/a.md`. | Within about a second each step shows in the sidebar (added, renamed, removed). `.git/a.md` changes nothing. `one.md` keeps its unsaved edits and "Unsaved" header. Switching to another window and back also refreshes the list. |
| NB-16 Open file removed | With `one.md` open and edited, run `rm ~/kb-e2e/one.md`. | A warning toast says the file was removed from disk. The cells and edits stay, the header reads "Unsaved", and `⌘S` writes `one.md` again. |
| NB-17 Empty shell | Blank state, launch the app, stay on Welcome or Setup. | The sidebar has no workspace title, no file list and no "No notebooks in this folder." Above Runtimes, Secrets, Doctor and Settings it shows `Open folder…`, `New notebook` and up to five recent folders (each reopens its folder). The status bar is absent. `⌘N` or opening a folder brings the file list and the status bar back without a jump. |
| NB-18 Draft location | Open a folder that is not trusted, press `⌘N`. | The Restricted Mode banner names the folder. An amber "Not saved yet" notice names the folder Save will use and offers "Change folder…". It disappears after Save. |

## CELL — Code cells and kernels

Setup: a notebook with one Rust cell.

| Id | Steps | Expected |
|----|-------|----------|
| CELL-1 Run Rust | Run `1 + 1` with the play button, `⇧↵` or `⌘↵`. | The kernel starts on first use; "Running… 0.x s" shows, then the result `2`. The Runtimes view lists Rust as Running. |

| CELL-2 Counters | Run two cells. With Settings "Show Execution Counters" on, then off. | Counters `[1]`, `[2]` appear and disappear with the switch. |
| CELL-3 Stdout / stderr | Run `println!("hi"); eprintln!("oops");`. | `hi` and `oops` both show, stderr distinguished from stdout. |
| CELL-4 Error | Run `let x: i32 = "a";`. | An error output with the compiler message; the app stays usable and the next cell runs. |
| CELL-4b Panic | Run `let v: Vec<i32> = vec![]; v[3]`, then add a cell after it and `Run All`. | The first cell is `Failed` with the panic message in red, the line of the cell is visible first, `Show full trace` reveals the EvCxR frames, and Run All stops before the second cell. |
| CELL-5 State | Run `let a = 40;` then in another cell `a + 2`. | `42`: the kernel keeps state between cells. |
| CELL-6 Run Python | Change a cell's language to Python with the language menu, run `print(1 + 1)`. | The `python3` kernel starts; `2` is printed. Only one kernel runs at a time: Rust is stopped when Python starts. |
| CELL-7 Run All | `Run All` in the header with 3 cells. | They run top to bottom; the header button reads "Stop" while running. |
| CELL-8 Run All stops | One cell in the middle errors. | Run All stops at the failing cell; the cells after it do not run. |
| CELL-9 Interrupt | Run `std::thread::sleep(std::time::Duration::from_secs(60));`, press `⌘.`. | Toast "Interrupt signal sent to the kernel"; the cell ends within seconds as `Interrupted` (amber, no Homebrew message) and the kernel still works. EvCxR restarts its worker, so variables from earlier cells are gone. |
| CELL-9b Interrupt Python | Run `x = 7` in a Python cell, then `import time; time.sleep(60)` and press `⌘.`. Run `x`. | The sleeping cell ends as `Interrupted`; `x` still returns `7`. |
| CELL-10 Stop button | Start a long cell, click `Stop` on it. | The run stops. |
| CELL-10b Stop kernel | Start a long Rust cell, then `Stop` the kernel from Runtimes. | The cell ends without the "Subprocess terminated with signal 9… Homebrew" message. |
| CELL-11 Delete cell | `Delete cell` on a cell. | It disappears and the notebook is "Unsaved". |
| CELL-12 Insert cells | Hover a cell and use `+ Code` and `+ Notes` in the insert bar under it; switch a code cell to SQL with its language pill. | A cell of that kind is added at that position. The bar shows only while the cell above is hovered or focused, and always in an empty notebook. |
| CELL-13 Language menu | Change a cell between Rust, Python and SQL. | The editor's highlighting and placeholder follow the language. |
| CELL-14 No kernel | Rename the `rust` kernelspec folder away and run a Rust cell. | The cell reads "Rust is not set up on this machine yet." with a `Configure Rust` button that starts the setup and opens Doctor on its live log, no crash. Restore the folder afterwards. |
| CELL-14b Other kernel kept | With a Rust kernel running and a variable defined, run a Python cell on a machine with no `python3` kernelspec. | The cell reads "Python is not set up on this machine yet." with `Configure Python` (starts the Python setup and opens Doctor). The Rust kernel is still running and its variable is still there. |
| CELL-15 Quit stops kernels | Run a cell, quit the app, then `pgrep -fl evcxr`. | No kernel process is left behind. |
| CELL-16 Insert focus | Click `+ Code`, then `+ Code` again under the new cell, and type without clicking. | The new cell's editor has the caret and receives the text; no extra cell appears. |
| CELL-17 Outline numbers | Open a notebook with a note between two code cells; open the Inspector Outline. | Code entries read `Cell 1`, `Cell 2`, matching the editors' `[1]`, `[2]`; notes only contribute their headings. |

## SQL — Embedded DuckDB

| Id | Steps | Expected |
|----|-------|----------|
| SQL-1 Query | SQL cell: `select 1 as n, 'a' as s;`, run. | A table with columns `n`, `s` and one row. Runtimes shows "SQL • DuckDB (Embedded)". |
| SQL-2 Tables persist | Cell 1: `create table t as select * from range(5) r(i);`. Cell 2: `select count(*) from t;`. | `5`: tables survive between cells. |
| SQL-3 Row cap | `select * from range(1000);` | The table shows 500 rows and the caption "showing 500 of 1,000 rows (truncated)". |
| SQL-4 Local file | Put `data.csv` (`a,b` / `1,2`) in `~/kb-e2e`, run `select * from 'data.csv';`. | Rows read from the notebook's folder. |
| SQL-5 Error | `select * from nope;` | An error output; the engine still works. |
| SQL-6 Interrupt | Run a heavy query (`select count(*) from range(1000000000) a, range(1000) b;`), press `⌘.`. | The query is interrupted. |
| SQL-7 Reset | Runtimes, SQL card, `Reset`. Then `select count(*) from t;`. | The table is gone (error "table does not exist"). |
| SQL-8 Reset on restart and folder change | Create a table, restart the kernel from Runtimes; later change folder. | Tables are dropped in both cases. |
| SQL-9 Restricted | Revoke trust, run a SQL cell. | Refused with "Restricted Mode": SQL is gated like code. |

## CACHE — Cached outputs

| Id | Steps | Expected |
|----|-------|----------|
| CACHE-1 Restore | Run a cell, close the notebook, reopen it (or relaunch). | The output is back with a `Cached` badge, without running the kernel. |
| CACHE-2 Stale | Edit the cached cell's code. | The badge reads `Cached · Edited` and the cell shows "Edited • Stale"; its run button reads "Re-run". |
| CACHE-3 Re-run | Re-run the stale cell. | New output, the badge goes away. |
| CACHE-4 Clear | Click `Clear` on a cached output, reopen the notebook. | The output is gone and does not come back. |
| CACHE-5 Not in the file | `cat` the `.md` after running cells. | No output text in the file. |
| CACHE-6 Size limit | Run a cell printing more than 512 KB (`for i in 0..200000 { println!("{i:08}"); }`), reopen. | That run is not cached. |
| CACHE-7 Table output | Cache a SQL result, reopen. | The table is restored. |

## REC — Recent workspaces (Home)

| Id | Steps | Expected |
|----|-------|----------|
| REC-1 Listing | Open or save notebooks in two folders, close the notebook, go to Home. | "Recent workspaces" lists both folders, latest first, each with its name, its path (home shown as `~`), its age and a `Trusted` or `Restricted` pill. |
| REC-2 Open | Click a row. | The folder becomes the workspace: the sidebar lists its notebooks, and its trust is the one saved for that folder. No notebook is opened. |
| REC-3 Remove | Hover a row and click `×`. | It leaves the list; the folder stays on disk. |
| REC-4 Cap | Open 11 different folders. | At most 10 are listed. |
| REC-5 Missing folder | Rename a listed folder in Finder, return to Home. | The entry disappears and stays gone. |
| REC-6 Live trust | Trust a listed folder from its banner, go back to Home. | Its pill reads `Trusted`. Revoking the trust in Settings turns it back to `Restricted`. |
| REC-7 Empty | Remove every row. | "Workspaces you open will show up here." replaces the list; `Open Folder…` and the quick actions stay. |

## MD — Notes (Markdown) cells

| Id | Steps | Expected |
|----|-------|----------|
| MD-1 Preview | `+ Notes`, double-click, type `# Title` and `- item`, press `⇧↵`. | A rendered heading and list. An empty note shows "Empty note — double-click to edit". |
| MD-2 Edit in place | Double-click the rendered note. | It switches back to the editor with the source. |
| MD-3 Outline | Add notes with several headings. | The Inspector's Outline lists them; the notebook is "Unsaved" and the headings survive save and reopen. |
| MD-4 Notes never run | Run All with a Notes cell in the middle. | Notes are skipped. |

## CRATE — Crate dependencies (Rust)

Setup: Inspector open (right panel), Rust kernel.

| Id | Steps | Expected |
|----|-------|----------|
| CRATE-1 Add | In the Inspector, `Add crate (name@ver)`: `serde_json@1`. Run `serde_json::json!({"a":1}).to_string()`. | The crate is listed; it is saved in the notebook's frontmatter (`head ~/kb-e2e/one.md`); the cell returns the JSON string. |
| CRATE-2 Without version | Add `rand`. | Added and loadable. |
| CRATE-3 Bad name | Add `not a crate!!`. | An error shows in the UI; the list does not change. |
| CRATE-4 Remove | Remove a loaded crate with its `Remove` button. | A warning asks to restart the kernel (EvCxR cannot unload). After `Restart` in Runtimes the crate is not loaded. |
| CRATE-5 Restricted | Revoke trust. | The input reads "Add Crate (Paused)" and nothing is built. |
| CRATE-6 Reopen | Reopen the notebook and run a cell using the crate. | The crate is loaded before the cell runs. |
| CRATE-7 Duplicate | Add `serde`, then `serde` again. | The second add shows "serde is already added", not an "Added crate" toast; the list is unchanged. |
| CRATE-8 Contextual panel | Open a notebook with only Python or SQL cells and no crates; then add a Rust cell. | The Inspector shows only Variables and Outline; the Crates tab appears once a Rust cell exists. |

## TRUST — Workspace Trust

| Id | Steps | Expected |
|----|-------|----------|
| TRUST-1 Default | Open a folder never trusted. | Amber "Restricted Mode" banner that names the folder and says execution stays paused until you trust it; running a Rust, Python or SQL cell is refused. |
| TRUST-2 Trust | Banner `Trust Workspace`. | Toast "Workspace trusted — code execution enabled"; banner gone; cells run. |
| TRUST-3 Persist | Relaunch. | The folder is still trusted. A different, new folder is Restricted. |
| TRUST-4 Revoke | Settings, Workspace Trust, turn the switch off. | Toast "Switched to Restricted Mode"; the banner returns; cells are refused; a running kernel is stopped and the SQL tables are dropped. |
| TRUST-5 Inspect | Banner `Inspect Files`. | Shows the workspace folder in Finder and opens the sidebar if it was hidden; the workspace stays in Restricted Mode. See KEY-18..KEY-20. |
| TRUST-6 Needs a folder | With no folder open, on the first-launch screen and on Home. | No Restricted Mode banner is shown and there is no `Trust Workspace` action. A direct request to trust is refused: "open a folder or save the notebook first". |
| TRUST-7 Per folder | Trust folder A, open notebook of folder B. | B is Restricted, A stays trusted. |

## RT — Runtimes

| Id | Steps | Expected |
|----|-------|----------|
| RT-1 Discovery | Open Runtimes. | Rust (and Python if installed) kernelspecs are listed with their path and a language pill. With none, a hint shows `evcxr_jupyter --install`. |
| RT-1b Homebrew Python | With JupyterLab installed by Homebrew and no `python3` kernelspec added by hand, click `Discover Kernels`. | `python3` is listed and a Python cell runs. Renaming `jupyter` out of the `PATH` leaves the Rust kernel listed and shows no error. |
| RT-1c App kernels folder | Copy a working kernelspec folder into `~/Library/Application Support/dev.kernbook.app/kernels/`, then `Discover Kernels`. | The kernel is listed and runs. A kernelspec of the same name in `~/Library/Jupyter/kernels` wins. Nothing is written to `~/Library/Jupyter/kernels`. |
| RT-2 Start | `Start` on Rust. | "Starting…", then "Running"; the header shows "rust ready". |
| RT-3 Restart | `Restart` on a running kernel. | "Working…", back to Running; variables from before are gone. |
| RT-4 Stop | `Stop`. | "Stopped"; the header shows "No kernel". |
| RT-5 One kernel | Start Python while Rust runs. | Rust stops; only one is Running. |
| RT-6 Cargo cache | In the Inspector, note "Shared Cargo Cache • N", click `Clean`. | The size drops to ~0 and a toast reports the bytes freed. Cells still run (they rebuild). |
| RT-7 Header status | Compare the header with `rustc --version`. | The version matches. |
| RT-8 Auto discovery | Quit, relaunch, open Runtimes without pressing anything. | Installed kernels are listed at once; `Discover Kernels` only refreshes. The subtitle names no single folder. |
| RT-9 Restricted Mode | In a folder that is not trusted, open Runtimes. | While it searches the page says "Looking for kernels…", never "No kernel detected". Every Start button is disabled with the tooltip "Trust this folder to start a kernel"; after trusting, Start works. |

## DOC — Doctor and Auto-Configure

| Id | Steps | Expected |
|----|-------|----------|
| DOC-1 Checks | Open Doctor. | One row per check with a status badge, and no "N / M Checks Passed" summary badge. |
| DOC-2 Re-run | `Re-run Checks`. | "Checking…", then the same or updated results. |
| DOC-3 Manual fix | On a failing check, click `Manual fix`, then the copy icon. | A popover "Fix it yourself" shows the command as selectable text; the copy icon gives the toast "Command copied" and puts it on the clipboard. No command is printed in the row. `Manual fix` sits next to `Configure` on every check that has a command. |
| DOC-4 Export | `Export Redacted Report`, pick a path. | Toast "Report written to …". The file has no `$HOME` path (shown as `~`) and no secret value (`grep hello-123`). |
| DOC-5 Configure a language | On a machine with no Python kernel, Doctor → Python → `Configure`. | A drawer opens at once under the `Python kernel` row (no panel at the top of the page) with `Step 1 of 2`, the elapsed time (`0:14`) and the list of steps (`Create the Python environment`, `Register the Python kernel`), each with its own state (check `Done`, spinner `In progress`, circle `Waiting`). The current step has a thin bar and the latest log line under it; `Show log` opens the full log (the environment creation, `ipykernel`). The drawer closes by itself when the run succeeds, the Python group turns `Ready` and a Python cell runs, without relaunching. Only files under `~/Library/Application Support/dev.kernbook.app/` and nothing in `~/Library/Jupyter/kernels` or the shell profile changed. |
| DOC-5c Configure Rust from nothing | On a Mac with no Rust, no Command Line Tools: Doctor → Rust → `Configure`. | Apple's installer opens and the log reads "Waiting for the installation to finish…"; once it ends the run continues by itself with `rustup-init` (download, `SHA-256 verified`, install in `~/.cargo`), then the registration of the bundled `evcxr_jupyter` in the app's kernels folder; nothing is compiled. `~/.zshrc` is untouched. A Rust cell runs afterwards. |
| DOC-5d No chaining | With Python and Rust missing, click `Configure` on the `rustc` row only. | Only the toolchain installs. Nothing starts on the `rust-src`, `evcxr_jupyter` or Python rows, and there is no page-wide `Auto-Configure` button. |
| DOC-5b No rustc | With `rustc`, `rustup` and `cargo` off the `PATH` (see DOC-8), open Doctor. | `rustc` shows Missing with `Configure` and `Manual fix`. `rust-src` shows a disabled `Configure` with "Requires rustc" next to it; `evcxr_jupyter` keeps an enabled `Configure` (registering the bundled binary needs no compiler). Once the `rustc` run is done `rust-src` turns `Ready`, or `Configure` is available again. |
| DOC-5f Honest progress | Run `Configure` on `rustc` or Python, and watch the bar. | During the `rustup-init` download only, the current step reads `Downloading 42%` and its bar is filled in step with the real size. For the extraction, `rustup component add`, and the environment creation it reads `In progress` and the bar slides with no percentage (and stays still with Reduce Motion on). The count (`Step 2 of 2`) and the elapsed time keep going; the latest line follows what is running and starts empty on each new step. |
| DOC-5i One drawer per item | With Rust missing, start the Rust setup from the welcome screen or from a Rust cell (`Configure Rust`), then watch Doctor. | Three drawers, one under each row. A log line appears only in the drawer of the step that wrote it: the `rustup-init` lines under `rustc`, the registration line under `evcxr_jupyter`. Each drawer has its own step count and clock, `Cancel` shows on the item being worked on, and a drawer closes once its row is ready. |
| DOC-5g Log follow | During a long step, click `Show log`, scroll it up, then back to the bottom, then `Hide log`. | The log is closed by default. New lines follow the bottom until you scroll up, and resume once you come back. `Hide log` collapses it and keeps the steps, time and latest line. |
| DOC-5h Stopped steps | Make a step fail (offline), then run it again and cancel it. | After an error the step shows a cross and `Stopped` with the error line under it; the later steps stay `Waiting`. After `Cancel` the step reads `Cancelled` with no line under it. In both cases the drawer stays until the next run. |
| DOC-5e Wrong download | Edit the pinned `rustup-init` SHA-256 in a debug build and `Configure` `rustc`. | The log shows `SHA-256 mismatch`, the run stops on an error and the downloaded file is deleted. |
| DOC-5j Bundled tools | In a release build, run `codesign --verify --deep --strict kernbook.app`, then `ls kernbook.app/Contents/MacOS`. Move the app to another folder and open Doctor. | `uv` and `evcxr_jupyter` sit next to the app binary and the signature verifies (on a universal build, `lipo -archs` lists `x86_64 arm64` for both). After the move `evcxr_jupyter` reads `Not Registered`; `Configure` points the kernelspec at the new path and a Rust cell runs. |
| DOC-6 Cancel | Start `Configure` and press `Cancel` in the row's drawer during a download, then during the Apple installer wait. | The run stops, the drawer stays on the row with "Cancelled" and no `Cancel` button, the download leaves no `tmp/*.part`, and no further step starts. |
| DOC-7 After setup | After a run that succeeded, failed or was cancelled. | Doctor, the kernel list and the header's kernel status refresh without relaunching, and a failed or cancelled drawer keeps its log until the next run. |
| DOC-8 Minimal PATH | Quit the app, then start it with `env -i HOME=$HOME PATH=/usr/bin:/bin ./target/debug/kernbook-app`, or open the bundled `.app` from Finder. Open Doctor, run `Auto-Configure` if a check is missing, then `Re-run Checks`. | The status pill and Doctor show the same `rustc` version and reach `4 / 4`, as in a launch from a full shell. |

## SET — Settings and appearance

| Id | Steps | Expected |
|----|-------|----------|
| SET-1 Theme | Settings → General, Light / Dark; also `⌘⇧L`. | The whole UI switches; the palette item "Switch Theme: Light / Dark" does the same. |
| SET-2 Reduce Motion | Toggle it. | Animations (the kernel "breathing" dot) stop or return. |
| SET-3 Canvas width | Toggle Default / Full Width. | The notebook column width changes. |
| SET-4 Counters | Toggle "Show Execution Counters [1]". | See CELL-2. |
| SET-5 Persist | Change all of them, relaunch. | They are restored at launch. |
| SET-6 Shortcut | `⌘,`. | Opens Settings. |
| SET-7 Trust switch | Workspace Trust switch. | See TRUST-4. |
| SET-8 Dark editors | Open a notebook with a Rust, a Python and a SQL cell, in a trusted and a restricted workspace. `⇧⌘L`, then again. | Editor background, gutter, caret, selection and syntax colors follow the theme at once, without reload. Text stays readable in dark mode (comments, punctuation, keywords, strings). |
| SET-9 Responsive titlebar | Open a notebook, then Welcome and Settings. Resize from 1440 wide down to the 900×640 minimum. | No overlap or clipping at any size. Below 1024 the search is an icon next to the right-hand buttons (the empty middle stays draggable) and `Save` / `Run All` lose their labels; below 1280 the kernel badge, Saved badge and `Save As…` hide. The logo, sidebar toggle, Run All, theme and inspector buttons stay visible and clickable. |
| SET-10 Traffic lights | Open any view at 1440×900. | The red, yellow and green buttons sit on the same horizontal axis as the sidebar button, the logo and the right-hand controls; the window drags from the empty middle of the titlebar. |
| SET-11 Default folder | Settings → Storage. Click Change…, pick a folder, relaunch. | The path shows and survives the relaunch. Without a choice it reads `~/Documents/Kernbook` (with your home path). Save As on a new notebook opens in that folder. |
| SET-12 Pickers open in the default folder | Click Open Folder… on Home, then Open Notebook…. | Both pickers start in the default folder from SET-11 (the nearest existing parent if it is missing), not in the last temporary folder. |
| SET-13 Version | Settings → About. | `Version` shows the app's `major.minor.patch` from `tauri.conf.json` (for example `0.1.0`), and no version appears on the onboarding screen. |

## PAL — Command palette and shortcuts

| Id | Steps | Expected |
|----|-------|----------|
| PAL-1 Open | `⌘P`, type a few letters. | The palette opens and filters its commands and the folder's notebooks (choosing a notebook opens it); "No matching commands or notebooks." for nonsense. |
| PAL-2 Commands | Run each: Run All Cells, Restart Active Kernel (goes to Runtimes), Interrupt Execution, New Notebook, Save Notebook, Save Notebook As…, Switch Theme, Open Runtimes Manager, Run Environment Doctor, Open Secrets (Keychain), Open Settings. | Each does what it says. |
| PAL-3 Known stubs | "Add Rust Crate Dependency" and "Export Notebook to Cargo Project". | Both only switch to the notebook view today; no export happens. If one gains behaviour, move it into its own section. |
| PAL-4 Shortcuts | Every shortcut of the README table. | See the KEY section. |

---

## SEC — Secrets (Keychain, injection, Touch ID)

Setup: workspace `~/kb-e2e` with a notebook that has a Rust cell `std::env::var("KB_TEST")`. Stay in Restricted Mode until a scenario says to trust.

| Id | Steps | Expected |
|----|-------|----------|
| SEC-1 Create | Secrets view, scope Workspace, `+ New Secret`, key `kb_test`, value `hello-123`, save. | Toast "Secret stored in the macOS Keychain". Row `KB_TEST` (uppercased) shows `••••••••••••-123` and "Never used". The value appears nowhere on screen. |
| SEC-2 Reveal | Click `Reveal (Touch ID)` on `KB_TEST`, authenticate. | The button reads "Authenticating…" and is disabled while the system prompt is up. After success the row shows `hello-123` and the button reads "Hide". |
| SEC-3 Reveal cancelled | Click Reveal, then cancel the prompt. | Toast "Authentication cancelled". The value stays masked. No crash; the button is usable again. |
| SEC-4 Password fallback | Close the lid with an external display, or use a Mac without Touch ID, then Reveal. | The prompt offers the macOS session password and a correct one reveals the value. |
| SEC-5 Auto-hide | Reveal and wait. Reveal again, switch to another view, come back. | The value is masked after ~15 s. After a view change it is masked on return. |
| SEC-6 Restricted Mode | With the workspace untrusted, start the `rust` kernel from Runtimes. | No Keychain prompt. "Last used" stays "Never used". Running a cell is refused ("Restricted Mode"). |
| SEC-7 Injection | Trust the workspace, restart the kernel, run `std::env::var("KB_TEST")`. | `Ok("hello-123")`. The secret's row now reads "Used … ago" (hover shows the exact date and time). |
| SEC-8 Priority | Add a Global `KB_TEST` = `global-value`, restart the kernel, run the cell. | Still `hello-123` (Workspace wins). Delete the Workspace one, restart: now `global-value`. |
| SEC-9 Restart banner | Kernel running, edit or delete a secret in the Secrets view. | An amber banner "Secrets changed…" with `Restart Kernel` appears. Clicking it restarts the kernel, the banner disappears and the cell shows the new value. Stopping or restarting from Runtimes also clears it. It never appears with no kernel running. |
| SEC-10 No leak | `grep -r hello-123 ~/kb-e2e`; `sqlite3 "$HOME/Library/Application Support/dev.kernbook.app/kernbook.db" "select * from secrets_meta"`; export the Doctor report and grep it; read the terminal running `cargo tauri dev`. | No value anywhere. `secrets_meta` holds only scope, key, masked hint and a Unix time. |
| SEC-21 Reveal on the bundle | Build the bundle (`cargo tauri build --debug --bundles app`), open `kernbook.app` from Finder (not `cargo tauri dev`), Secrets → `Reveal (Touch ID)` on `KB_TEST`, three times in a row, then once more after `Hide`. | The system Touch ID or password sheet appears every time, before any value. The value shows only after a successful prompt. If no sheet is visible, look for it behind the window (`⌘Tab`) and record what you saw. |
| SEC-22 Reveal fails closed | Reveal, then press `Esc` on the sheet; reveal again and enter a wrong password until it fails. | Toast "Authentication cancelled" or "Authentication failed: …". The value stays masked in both cases. |
| SEC-23 Secret not cached | Trust the workspace, restart the kernel, run `std::env::var("KB_TEST")` in a cell, quit and relaunch, reopen the notebook. Then `sqlite3 "$HOME/Library/Application Support/dev.kernbook.app/kernbook.db" "select count(*) from cell_output_cache where events_json like '%hello-123%'"`. | The cell shows no `Cached` output, and the count is 0. |
| SEC-24 Delete purges the cache | Run a cell that prints `1+1` (cached), then create, edit or delete a Global secret. Reopen the notebook. | The cached output is gone after the change. For a Workspace secret only notebooks under that folder lose their cache. |
| SEC-25 Edited secret | Kernel running with `KB_TEST`; change its value, run the cell printing it, relaunch, reopen. | No cached output, and the old value is in no row of `cell_output_cache`. After `Restart Kernel` the cell printing the new value is still not cached, and a cell that prints `1+1` is cached again. |
| SEC-26 Encoded copies | With `KB_TEST` set and the kernel started after it, run cells that print the value in Base64 (`base64` of it, with and without `=`), URL-safe Base64, percent-encoded (`%68%65...`) and hex. Relaunch, reopen. | None of these cells comes back with a `Cached` badge, and `select count(*) from cell_output_cache` finds none of the encoded forms. A cell printing `1+1` is still cached. |
| SEC-27 Keychain failure | Create two Global secrets, delete one of them in Keychain Access (the kernbook entry stays listed in Secrets), then run a cell that prints `1+1` and one that prints the other secret. Relaunch, reopen. | Neither cell is cached: one unreadable secret blocks all caching. Creating the entry again, or deleting the leftover row in Secrets, caches runs again. |
| SEC-28 Deleted since launch | Kernel running with `KB_TEST`; delete `KB_TEST` in Secrets, run the cell printing it (the kernel still has it), relaunch, reopen. | No cached output, and the value is in no row of `cell_output_cache`. |
| SEC-11 Python kernel | Switch a cell to Python, run `import os; print(os.environ["KB_TEST"])` after a restart. | The same value: injection works for Python too. |
| SEC-12 Copy reference | `Copy Reference` on a row. | Toast "Copied Rust env reference"; the clipboard holds `std::env::var("KB_TEST")?`. |
| SEC-13 Delete | `Delete` on a secret. | The row goes away, and `security find-generic-password -s dev.kernbook.secrets.Workspace -a KB_TEST` finds nothing. |
| SEC-14 Scope filter | Switch Workspace / Global. | Only that scope's secrets are listed. |
| SEC-15 Empty input | Create a secret with an empty key or value. | Refused; nothing is stored. |
| SEC-16 Shortcut and palette | `⌘K`; then `⌘P` → "Open Secrets (Keychain)". | Both open the Secrets view. |
| SEC-17 Folder isolation | With `KB_TEST` as a Workspace secret in `~/kb-e2e`, open a notebook of another folder (`~/kb-e2e-b`), go to Secrets. | The Workspace tab there does not list `KB_TEST`; `Global` secrets are still listed. Creating `KB_TEST` in `~/kb-e2e-b` gives a separate value; going back to `~/kb-e2e` shows the first one. |
| SEC-18 Folder isolation, kernel | Trust both folders. Run the `KB_TEST` cell in `~/kb-e2e`, then open a notebook in `~/kb-e2e-b`. | The kernel is stopped on the folder change (Runtimes shows Stopped). After a restart the cell in `~/kb-e2e-b` sees only its own secrets plus the Global ones. |
| SEC-19 No folder | Fresh start on Welcome (no folder open), open Secrets. | Only Global is usable: the Workspace tab is disabled with a hint, and `+ New Secret` is disabled while it would target Workspace. |
| SEC-20 Revoke stops the kernel | Kernel running with injected secrets, Settings → Workspace Trust off. | The kernel stops at once: Runtimes shows Stopped and `pgrep -fl evcxr` finds nothing. Trusting again and running a cell starts a new kernel. |


## VAR — Inspector Variables

Setup: a trusted workspace with a notebook open, the Inspector open on the **Variables** tab. Python scenarios need `ipykernel` registered as `python3`.

| Id | Steps | Expected |
|----|-------|----------|
| VAR-1 Empty | Fresh launch or after a Stop and a SQL Reset. | "No variables or tables yet…", count `0 variables`. |
| VAR-2 DuckDB | SQL cell: `create table t as select * from range(5) r(i); create view v as select * from t;`, run. | A `DuckDB` group: `t` with badge `table` and `1 cols · 5 rows`, `v` with badge `view` and `1 cols · view`. |
| VAR-3 View is not queried | SQL cell: `create view slow as select i from range(1000000000000) r(i);`, run, then `Refresh`. | The list answers at once; `slow` shows `1 cols · view`. |
| VAR-4 Python | Python cell: `import os; from os import path; x = 5; s = "hi" * 100; def f(): pass`, run. | A `Python` group with `x` (`int`, `5`), `s` (`str`, preview cut at 120 characters, full text in the tooltip) and `f` (`function`). No `os` and no `path`. |
| VAR-5 Python history | After VAR-4, run a Python cell that evaluates `x`. | Its counter is the next one in sequence: `Refresh` and the automatic refreshes did not use a number. |
| VAR-6 Rust | Rust cell: `let answer = 42; let names = vec!["a".to_string()];`, run. | A `Rust` group with `answer` (`i32`) and `names` (a `Vec` type), no value line under them. |
| VAR-7 Auto refresh | Run a cell that defines a new variable; then run one that fails. | The first run adds the variable without clicking. The failed run changes nothing in the list. |
| VAR-8 Running cell | Run `std::thread::sleep(std::time::Duration::from_secs(10));`, click `Refresh` meanwhile. | The cell is not interrupted and `Refresh` does not wait for it; kernel variables reappear after the run ends. DuckDB tables stay listed. |
| VAR-9 Reset, Restart, Stop | Runtimes: `Reset` on SQL, then `Restart` and `Stop` on the kernel, going back to the notebook each time. | `Reset` removes the DuckDB group. `Restart` and `Stop` remove the kernel's group. |
| VAR-10 Folder change | With variables and tables present, open a notebook of another folder. | The DuckDB group disappears (tables are dropped on a folder change). Kernel variables stay, unless the kernel held secrets: it is then stopped and its group disappears too. |
| VAR-11 Restricted | Settings, turn Workspace Trust off. | The tab says "Restricted Mode: trust this workspace to inspect variables." and `Refresh` is disabled. Trusting again and running a cell lists variables again. |
| VAR-12 Relaunch | Quit and reopen the app. | The list is empty until a cell runs: variables are never persisted or cached. |

---

## KEY — Keyboard shortcuts and Inspect Files

Setup: a folder with two notebooks open in the sidebar, one notebook open. Shortcuts are the README table; the hints on screen must show the same keys.

| Id | Steps | Expected |
|----|-------|----------|
| KEY-1 Palette | `⌘P`, type `doc`, `↓`/`↵` to pick "Run Environment Doctor", then `⌘P` and `Esc`. | The palette opens with its commands and notebooks (never a blank page), filters as you type, `↵` runs the item, `Esc` closes it. `⌘P` pressed while it is open closes it. |
| KEY-2 Secrets | From Welcome, a notebook and Settings in turn, `⌘K`. | The Secrets view opens each time; the palette does not open. The sidebar shows `⌘K` next to Secrets. |
| KEY-3 Settings | `⌘,`. | Settings opens. The sidebar shows `⌘,` next to Settings. |
| KEY-4 Theme | `⇧⌘L`, twice. | Light/Dark switches, then back; the choice is still there after a relaunch. |
| KEY-5 New | `⌘N`; then edit and `⌘N` again. | An "Untitled" notebook opens. With unsaved edits, "Discard unsaved changes?" is asked first. |
| KEY-6 Open | `⌘O`, pick a notebook. | It opens (a `.ipynb` is refused as in NB-6). |
| KEY-7 Save | Edit a cell and click into the editor, `⌘S`. | "Saved <name>.md" toast and the header reads "Saved"; the editor did not swallow the key. |
| KEY-8 Save As | `⇧⌘S`, save as `copy.md`. | A second file is written and becomes the open notebook. |
| KEY-9 Interrupt | Run `std::thread::sleep(std::time::Duration::from_secs(60));`, press `⌘.`. | Toast "Interrupt signal sent to the kernel"; the cell ends. On a French layout (`⌘.` is `⇧⌘;`) it works too. |
| KEY-10 Run cell | Type `1 + 1` in a Rust cell, press `⇧↵`, then `⌘↵`. | The cell runs each time and no blank line is added to its code. |
| KEY-11 Note | Double-click a note, type, `⇧↵`; double-click again, `Esc`. | Each leaves the edit mode and shows the rendered note. |
| KEY-12 Escape | Open the palette, `Esc`; trigger "Discard unsaved changes?", `Esc`. | Each closes; nothing is discarded. |
| KEY-13 Over the palette | Open the palette, press `⌘N`. | The palette closes and the new notebook opens. |
| KEY-14 Ignored chords | `⌃⌘N`, `⌥⌘N`, `⇧⌘N`, `⇧⌘K`, `⇧⌘P`. | Nothing happens. |
| KEY-15 Editing keys | In a cell editor, a note and a Secrets input: `⌘C`, `⌘V`, `⌘X`, `⌘A`, `⌘Z`, `⇧⌘Z`. | Each behaves as in any macOS text field. |
| KEY-16 Quit with edits | With unsaved edits, `⌘Q`, then repeat with `⌘W`. | "Save before quitting?" is asked each time; Cancel keeps the app open, `Save and quit` saves then quits, `Quit without saving` quits. |
| KEY-21 Quit without edits | With nothing unsaved (or on Welcome), `⌘Q`, then repeat with `⌘W`. | "Quit kernbook?" is asked each time; Cancel keeps the app open, `Quit` quits and stops the kernel. The app menu reads "Quit kernbook ⌘Q". |
| KEY-17 Hints | Hover Save, Save As, New notebook, Open notebook; open the palette. | Titles read `⌘S`, `⇧⌘S`, `⌘N`, `⌘O`; the search bar shows `⌘P`; palette badges match the shortcuts above. |
| KEY-18 Inspect Files | Open a folder never trusted, hide the sidebar, banner `Inspect Files`. | The sidebar opens and Finder shows the workspace folder. The banner stays: nothing ran, still Restricted. |
| KEY-19 Inspect, no folder | With no folder open, on the first-launch screen and on Home. | No banner and no `Inspect Files` action is shown, so there is nothing to click. |
| KEY-20 Inspect, folder gone | Open a folder, delete or rename it in Finder, `Inspect Files`. | Error toast "Cannot open …"; the app keeps working. |

Not covered here: quitting from the Dock menu, which bypasses the confirmation.

---

## EXIT — Quitting leaves no kernel or background process

All fifteen scenarios are automated by `scripts/e2e-exit.sh`. It launches the real app with a scratch `HOME` and workspace, presses `⌘Q` and the window's close button for real, and compares `pgrep -f evcxr_jupyter` (and, for EXIT-9..11, the background task's `kernbook-bg-*/main.py` process and its port) with what ran before the launch. EXIT-9..11 and EXIT-14..15 press Start in the Pinned bar through the accessibility tree of the app's own pid. EXIT-12..15 start the Deno and Go runtimes and give the app a private `TMPDIR`, so every `deno jupyter`, `gonb`, `gopls`, compiled cell binary and `kernbook-bg-*` process they start carries the scratch folder in its command line and nothing else on the machine can be mistaken for it. They need `deno`, `go`, `gonb`, `goimports` and `gopls`. The script needs the Accessibility permission for the terminal that runs it, and a binary that embeds the frontend:

```bash
pnpm build:desktop && cargo build -p kernbook-app --features tauri/custom-protocol
scripts/e2e-exit.sh target/debug/kernbook-app            # all fifteen
scripts/e2e-exit.sh target/debug/kernbook-app EXIT-4     # one
```

Run the steps below by hand only when the script cannot run (no Accessibility permission, a different layout). Setup for a manual run: the bundled app (`cargo tauri build --bundles app`) or `cargo tauri dev`, a trusted scratch workspace with a Rust cell, and a terminal. Before each launch, run `pgrep -fl evcxr_jupyter` and note any process that already runs (a kernel from another tool is not kernbook's). Each scenario checks that no process outside that baseline remains within 5 seconds of quitting.

Not covered: a force quit (`kill -KILL`) or a crash skips the exit handler, so the kernels keep running until they are killed. A plain `kill -TERM` is covered by EXIT-7, EXIT-8, EXIT-11, EXIT-12 and EXIT-14.

| Id | Steps | Expected |
|----|-------|----------|
| EXIT-1 Cmd+Q after a run (automated) | Run `1 + 1` in a Rust cell, press `⌘Q`, confirm the quit prompt if one shows, then run `pgrep -fl evcxr_jupyter`. | No new `evcxr_jupyter` process. |
| EXIT-2 Red button after a run (automated) | Launch again, run `1 + 1`, click the red traffic light and confirm the quit prompt, then run `pgrep -fl evcxr_jupyter`. | No new `evcxr_jupyter` process. |
| EXIT-3 Pre-warmed kernel only (automated) | Launch with a notebook that has a Rust cell, run nothing, wait until Runtimes shows the pool badge as `Warm`, press `⌘Q`, then run `pgrep -fl evcxr_jupyter`. | No new process: the idle warm kernel is stopped too. |
| EXIT-4 Cmd+Q during a busy cell (automated) | Run `loop {}` in a Rust cell. In the terminal, run `ps -o pid,ppid,pgid,command -p "$(pgrep -f evcxr_jupyter | paste -sd, -)"` and note the process group of the kernel (`evcxr_jupyter --control_file …`) and its worker (`evcxr_jupyter`, no arguments). Press `⌘Q` and confirm. Run `pgrep -fl evcxr_jupyter` and `pgrep -g <that group id>`. | Both commands print nothing. The worker is not left running with parent `1`. |
| EXIT-5 Red button during a busy cell (automated) | Repeat EXIT-4, closing with the red traffic light instead of `⌘Q`. | Same as EXIT-4. |
| EXIT-6 Quit while warming (automated; the script retries until the quit lands before the Warm log line) | Launch and press `⌘Q` within a second or two of the window appearing, while the pool badge still reads `Warming`. Run `pgrep -fl evcxr_jupyter`. | No new process. |
| EXIT-7 SIGTERM while warm (automated) | Wait until the pool badge reads `Warm`, then run `kill -TERM <kernbook pid>` and `pgrep -fl evcxr_jupyter`. | The app exits through the same shutdown as a quit and no new process remains. |
| EXIT-8 SIGTERM during a busy cell (automated) | Run `loop {}`, then `kill -TERM <kernbook pid>` and check `pgrep -fl evcxr_jupyter` and `pgrep -g <kernel group id>`. | Both print nothing. |
| EXIT-9 Close the notebook with a background task (automated) | Open a notebook with a `python pinned background` http.server cell, press Start in the Pinned bar, wait for the port badge, then press Close notebook. Run `nc -z 127.0.0.1 <port>` and `pgrep -fl kernbook-bg-`. | The port refuses connections within 10 s and no `kernbook-bg-` process remains, with the app still running. |
| EXIT-10 Cmd+Q with a background task (automated) | Start the same task, press `⌘Q` and confirm. Run `nc -z 127.0.0.1 <port>`, `pgrep -fl kernbook-bg-` and `pgrep -fl evcxr_jupyter`. | Port closed, both `pgrep` print nothing new. |
| EXIT-11 SIGTERM with a background task (automated) | Start the same task, then `kill -TERM <kernbook pid>` and run the three checks of EXIT-10. | Same as EXIT-10. |
| EXIT-12 SIGTERM with a busy Deno cell (automated) | Open a notebook whose only cell is a `ts` cell with `while (true) {}`, run it, then `kill -TERM <kernbook pid>` and `pgrep -fl deno`. | The Deno kernel exits with the app; no `deno jupyter` of this run remains. |
| EXIT-13 Cmd+Q with a busy Go cell (automated) | Open a notebook whose only cell is a `go` cell with `%%` on the first line and `for {}` on the second, run it, wait until `pgrep -fl gonb_` shows the compiled cell, press `⌘Q` and confirm. Run `pgrep -fl gonb` and `pgrep -fl gopls`. | No `gonb`, no compiled `gonb_*` cell binary and no `gopls` of this run remains. |
| EXIT-14 SIGTERM with a Deno background server (automated) | Pin a `ts` cell running `Deno.serve({ port: <port>, hostname: "127.0.0.1" }, ...)` as a background task, press Start, then `kill -TERM <kernbook pid>`. Run `nc -z 127.0.0.1 <port>` and `pgrep -fl "deno run"`. | Port closed, no `deno run` process of this run. |
| EXIT-15 Cmd+Q with a Go background server (automated) | Pin a `go` cell that serves `net/http` on a fixed `127.0.0.1` port, press Start (the first build can take a while), then press `⌘Q` and confirm. Run `nc -z 127.0.0.1 <port>` and `pgrep -fl kernbook-bg-`. | Port closed, no compiled `cell` binary of this run. |

---

## POLY — TypeScript, JavaScript and Go cells

Setup: a trusted workspace with a notebook saved in it. Prerequisites for the happy paths: Deno 1.37 or newer (`brew install deno`), and Go with `gonb`, `goimports` and `gopls` (`brew install go`, then the `go install` line the Doctor shows for the Go kernel). Both runtimes are optional: the missing-tool rows below run on a machine without them, or with `deno` and `go` hidden from the `PATH` for the launch.

| Id | Steps | Expected |
|----|-------|----------|
| POLY-1 TypeScript cell | Add a cell with `+ Code`, set its language pill to TypeScript, run `const x: number = 21 * 2; x`. | The Deno kernel starts on first use and the cell shows `42`. The cell's language pill reads TypeScript. |
| POLY-2 State and JavaScript | In a second TypeScript cell run `x + 1`, then add a cell set to JavaScript and run `x`. | `43`, then `42`: TypeScript and JavaScript cells share one Deno kernel. |
| POLY-3 Rich output | Run `Deno.jupyter.display({"text/html": "<b>hi</b>"}, {raw: true})`. | A bold `hi` renders in the output, and a script in the HTML never runs. |
| POLY-4 Interrupt Deno | Run `while (true) {}`, then press `⌘.`. | The cell ends within a few seconds as `Interrupted`, the kernel stays in Runtimes as Running and `x` still returns `42`. |
| POLY-5 Go cell | Add a cell set to Go, run `var n = 21 * 2`. Then run a second cell with `import "fmt"` on the first line, `%%` on the second and `fmt.Println(n)` on the third. | `42` is printed. A statement written without the `%%` line is a gonb compile error, which is how gonb works: only declarations and imports run without `%%`. |
| POLY-6 Go state | Run `%%`, newline, `fmt.Println(n + 1)`. | `43`. |
| POLY-7 Interrupt Go | Run `%%`, newline, `for {}`, then press `⌘.`. Run `%%`, newline, `fmt.Println(n)`. | The loop ends as `Interrupted` and the kernel survives; the last cell prints `42`. |
| POLY-8 Quit leaves nothing | With a Deno cell and a Go cell run, quit the app and run `pgrep -fl "deno jupyter"`, `pgrep -fl gonb` and `pgrep -fl gopls`. | No process of kernbook remains. A `gopls` that your editor started is not kernbook's: compare with the list from before the launch. |
| POLY-9 Deno background server | Add a `ts` cell with `Deno.serve({ port: 0, hostname: "127.0.0.1" }, () => new Response("hello"));`, pin it as Background and press Start. | State goes Starting then Running, a badge `http://127.0.0.1:<port>` appears, and a regular notebook cell running `await (await fetch("http://127.0.0.1:<port>/")).text()` returns `hello` while the task keeps running. |
| POLY-10 Go background server | Add a `go` cell that does `net.Listen("tcp", "127.0.0.1:0")`, prints `listening on` and the address, and calls `http.Serve`, with `fmt`, `net` and `net/http` imported. Pin it as Background and press Start. | State goes Building, Starting, Running, then a port badge appears. A plain `curl` of the badge URL answers. |
| POLY-11 Restart and Stop | Press Restart, then Stop, on each of the two tasks, then `nc -z 127.0.0.1 <port>` and `pgrep -fl kernbook-bg-`. | No "address already in use" in the log, the port is closed after Stop and no process remains. A build still running when Stop is pressed ends with it. |
| POLY-12 Secrets stay in the environment | Create a Global secret `KB_SECRET` with the value `hello-123`. In a pinned `ts` cell, log `Deno.env.get("KB_SECRET")?.length`, then in a pinned `go` cell print `len(os.Getenv("KB_SECRET"))`. Run `grep -r hello-123 "$TMPDIR"` while a task runs. | Both print `9`. The `grep` finds nothing, and `ps -axww` shows the value in no command line. |
| POLY-13 Restricted Mode | Revoke trust of the folder while a Deno task runs, then press Start on a Go task. | The Deno task stops. Start fails with the Restricted message for TypeScript, JavaScript and Go alike, and no process starts. |
| POLY-14 Clean `.md` | Save the notebook with both tasks running and open the file in a text editor. | The fences read ` ```ts pinned background ` and ` ```go pinned background ` followed by the source, with no pid, port, log or output. |
| POLY-15 Deno and Go missing | Launch with `deno` and `go` out of the `PATH` (`env PATH=/usr/bin:/bin ...` for the dev run) and open Doctor and Runtimes. | The Deno, Go toolchain and Go kernel cards read Missing, as warnings and not errors, each with its install command. Rust and Python still run. A TypeScript cell reads "Deno is not installed or is older than 1.37" and a Go cell "The Go kernel (gonb) is not installed", each pointing to the Doctor, and the app does not crash. |
| POLY-16 Old Deno | With a `deno` older than 1.37 first on the `PATH`, open Doctor. | The Deno card reads Outdated with `deno upgrade`. |

---

## BG — Pinned background tasks

Setup: a trusted workspace with a Python environment (Auto-Configure) and a notebook holding a `python pinned background` cell that runs `python -m http.server 0 --bind 127.0.0.1`, and a `rust pinned background` cell that binds a `TcpListener`.

| Id | Steps | Expected |
|---|---|---|
| BG-1 Start and port badge | Press Start in the Pinned bar. | State goes Starting then Running (Building first for Rust). A badge `http://127.0.0.1:<port>` appears; the link opens in the system browser. |
| BG-2 The notebook kernel stays free | While the server runs, run a regular cell that fetches the badge URL. | The cell completes in the usual time; the task stays Running. |
| BG-3 Restart | Press Restart. | The task stops, then starts again on a fresh port; no "Address already in use" in the log. |
| BG-4 Stop | Press Stop, then `nc -z 127.0.0.1 <port>` and `pgrep -fl kernbook-bg-`. | Port closed, no process. |
| BG-5 Log ring | Run a task that prints 2 000 lines. | The log panel keeps the last 500 and the UI stays responsive. |
| BG-6 Restricted Mode | Revoke trust while a task runs, then try Start. | The task stops; Start fails with `restricted` and a Trust prompt. |
| BG-7 Clean `.md` | Save the notebook with a task running and open the file in a text editor. | Only the fence ``` ```python pinned background ``` and the source: no pid, port, log or output. |

## WS — Workspace tree

| Id | Steps | Expected |
|---|---|---|
| WS-1 External change | With the sidebar open, create `outside.md` from a terminal in the workspace. | The tree shows it within about a second. |
| WS-2 No echo | Create, rename, move and delete from the sidebar, and save a notebook. | The tree updates once per action and does not refresh again by itself. |
| WS-3 Confinement | Try renaming to `../x`, moving a folder into itself, deleting the root, and opening a symlink that points outside the workspace. | Each is refused; nothing outside the workspace changes. |
| WS-4 Notes editor | In a Notes cell, type `/`, pick Heading and Table, paste `<img src=x onerror=alert(1)>` and `<script>alert(1)</script>`, then toggle Raw. | No alert, no script; the raw view is plain GFM and survives a save and reopen unchanged. |
| WS-5 Rich output | Show HTML with a `<script>`, an `<iframe>`, an SVG with `onload`, and a 20 MB image. | Script and frames never run, the SVG is an inert image, the oversized image is refused with a message. |

## LNX — Linux (WebKitGTK; not run on macOS)

Run on Ubuntu 22.04+ with the `.deb` and again with the `.AppImage` built by CI.

| Id | Steps | Expected |
|---|---|---|
| LNX-1 Install and launch | `sudo apt install ./kernbook_<version>_amd64.deb`, launch from the menu; repeat with the AppImage. | The window opens, fonts and scrollbars match the tokens, `⌘` hints read `Ctrl`. |
| LNX-2 Doctor | Open the Doctor view with and without GNOME Keyring, and with and without `mold`. | Secret Service and Linker cards show their state; a missing Secret Service warns with remediation text. |
| LNX-3 Secrets without a keyring | Stop the keyring, then save a secret. | The save fails with the "no secret store" message; nothing is written to disk in plain text. |
| LNX-4 Exit | Run EXIT-1, EXIT-7 and EXIT-11 by hand (`pgrep`, `kill -TERM`), and EXIT-12..15 if Deno and Go are installed. Interactive WebKitGTK behaviour has only been compiled and tested by GitHub Actions, never on a real Linux desktop. | No `evcxr_jupyter` and no background process remains. |

---

## Release smoke (before tagging)

Run NB-3, CELL-1, SQL-1, CACHE-1, REC-2, CRATE-1, TRUST-2, RT-3, DOC-1, SET-5, SEC-2, SEC-7, SEC-21, EXIT-1, EXIT-2, EXIT-4, EXIT-9, BG-3, WS-3, and POLY-1, POLY-5, POLY-9, POLY-15 when Deno and Go are installed, on the bundled app (`cargo tauri build --bundles app`), not only in dev mode.

---

## Template for a new feature

```markdown
## <AREA> — <Feature name>

Setup: <what to open, which data to prepare, which mode (trusted or restricted)>.

| Id | Steps | Expected |
|----|-------|----------|
| <AREA>-1 <short name> | <exact clicks and inputs> | <what is visible, which files or rows change> |
```

Cover for each feature: the happy path, a cancelled or failed path, Restricted Mode, what must **not**
leak or persist, and the state after a relaunch.
