#!/bin/sh
# Drives the real kernbook app on macOS and checks that closing it leaves no evcxr_jupyter and no background task
# behind (EXIT-1..15 in docs/manual-e2e.md). EXIT-9..11 start a pinned Python http.server from the Pinned bar, then
# close the notebook / press Cmd+Q / send SIGTERM and expect its port to be free and its process group gone.
# EXIT-12..15 do the same for the Deno and Go runtimes: a busy Deno kernel cell (SIGTERM), a busy gonb kernel cell
# (Cmd+Q), a pinned Deno.serve task (SIGTERM) and a pinned Go net/http task (Cmd+Q). Those four run the app with
# its own TMPDIR, so every kernel, gopls, cell binary and background binary it starts has the scratch folder in its
# command line and nothing else can be mistaken for it. Real keystrokes (Cmd+Q), the real red close button and
# real clicks, so the terminal running it needs the Accessibility permission. The app runs with a scratch HOME and workspace; the toolchain and kernelspec
# are read from the real home, and the real Go module and build caches are reused (a cache only).
#
# Usage: scripts/e2e-exit.sh <path to a kernbook-app binary that embeds the frontend> [EXIT-n ...]
# Build one with: pnpm build:desktop && cargo build -p kernbook-app --features tauri/custom-protocol
set -u

APP=${1:?usage: e2e-exit.sh <kernbook-app binary> [EXIT-n ...]}
shift
WANT=${*:-EXIT-1 EXIT-2 EXIT-3 EXIT-4 EXIT-5 EXIT-6 EXIT-7 EXIT-8 EXIT-9 EXIT-10 EXIT-11 EXIT-12 EXIT-13 EXIT-14 EXIT-15}
REAL_HOME=$HOME
GO_BIN="$(go env GOPATH 2>/dev/null || echo "${GOPATH:-$REAL_HOME/go}")/bin:$REAL_HOME/go/bin"
GO_CACHE=$(go env GOCACHE 2>/dev/null || echo "$REAL_HOME/Library/Caches/go-build")
S=$(mktemp -d "${TMPDIR:-/tmp}/kernbook-exit.XXXXXX")
S=$(printf %s "$S" | sed 's|//*|/|g') # Go cleans a doubled slash in the paths it prints, so match the clean form
WS=$(cd "$S" && mkdir ws && cd ws && pwd -P)
DB="$S/home/Library/Application Support/dev.kernbook.app/kernbook.db"
APP_PID=
FAILED=0
BG_USED=
M4=
BG_TRIES=40

# The first code cell sits at a fixed place for a window of the size in tauri.conf.json.
CELL_DX=351
CELL_DY=280

mkdir -p "$(dirname "$DB")"
printf '# Exit checks\n\n```rust\n1 + 1\n```\n' >"$WS/run.md"
printf '# Exit checks\n\n```rust\nloop {}\n```\n' >"$WS/loop.md"
# A background task: a Python http.server on a port picked now. The Python runner wants .venv/bin/python.
BG_PORT=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
PY_PORT=$BG_PORT
mkdir -p "$WS/.venv/bin"
ln -s "$(python3 -c 'import sys; print(sys.executable)')" "$WS/.venv/bin/python"
printf '# Exit checks\n\n```python pinned background\nimport http.server\nprint("serving on 127.0.0.1:%s", flush=True)\nhttp.server.ThreadingHTTPServer(("127.0.0.1", %s), http.server.SimpleHTTPRequestHandler).serve_forever()\n```\n' "$BG_PORT" "$BG_PORT" >"$WS/bg.md"
# M4: a Deno kernel cell and a gonb kernel cell that never end, and a pinned Deno and Go HTTP server each.
BT='```'
M4_PORT=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
printf '# Exit checks\n\n%sts\nwhile (true) {}\n%s\n' "$BT" "$BT" >"$WS/deno.md"
printf '# Exit checks\n\n%sgo\n%%%%\nfor {}\n%s\n' "$BT" "$BT" >"$WS/gonb.md"
printf '# Exit checks\n\n%sts pinned background\nDeno.serve({ port: %s, hostname: "127.0.0.1" }, () => new Response("ok"));\n%s\n' "$BT" "$M4_PORT" "$BT" >"$WS/denobg.md"
printf '# Exit checks\n\n%sgo pinned background\nimport (\n\t"fmt"\n\t"net"\n\t"net/http"\n)\nl, _ := net.Listen("tcp", "127.0.0.1:%s")\nfmt.Println("listening on", l.Addr())\nhttp.Serve(l, nil)\n%s\n' "$BT" "$M4_PORT" "$BT" >"$WS/gobg.md"
# Same schema as crates/kernbook-storage/src/db.rs; the app opens it with CREATE TABLE IF NOT EXISTS.
sqlite3 "$DB" "
CREATE TABLE IF NOT EXISTS trusted_workspaces (path TEXT PRIMARY KEY, trusted_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS recent_notebooks (path TEXT PRIMARY KEY, last_opened_at INTEGER NOT NULL);
INSERT INTO trusted_workspaces VALUES ('$WS', strftime('%s','now'));
INSERT INTO app_settings VALUES ('last_workspace_dir','$WS'),('onboarding_completed','1'),('last_notebook_path','$WS/run.md');"

cat >"$S/click.swift" <<'EOF'
import CoreGraphics
import Foundation
let a = CommandLine.arguments
let p = CGPoint(x: Double(a[1]) ?? 0, y: Double(a[2]) ?? 0)
for type in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
  CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
  usleep(80_000)
}
EOF
swiftc -O "$S/click.swift" -o "$S/click" || { echo "cannot compile the click helper"; exit 2; }

cat >"$S/press.swift" <<'EOF'
// Presses the first button of process $1 whose title, description or text is $2, found by walking the accessibility
// tree of that exact pid (System Events addresses processes by name, which an installed kernbook would share).
import ApplicationServices
import Foundation
let a = CommandLine.arguments
guard a.count == 3, let pid = pid_t(a[1]) else { exit(2) }
let want = a[2]
guard AXIsProcessTrusted() else { FileHandle.standardError.write(Data("no Accessibility permission\n".utf8)); exit(3) }
let app = AXUIElementCreateApplication(pid)
AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
func value(_ e: AXUIElement, _ k: String) -> CFTypeRef? {
  var v: CFTypeRef?
  return AXUIElementCopyAttributeValue(e, k as CFString, &v) == .success ? v : nil
}
func children(_ e: AXUIElement) -> [AXUIElement] { value(e, "AXChildren") as? [AXUIElement] ?? [] }
func named(_ e: AXUIElement) -> Bool {
  if let t = value(e, "AXTitle") as? String, t == want { return true }
  if let d = value(e, "AXDescription") as? String, d == want { return true }
  return children(e).contains { value($0, "AXRole") as? String == "AXStaticText" && value($0, "AXValue") as? String == want }
}
func find(_ e: AXUIElement, _ depth: Int) -> AXUIElement? {
  if value(e, "AXRole") as? String == "AXButton" && named(e) { return e }
  if depth >= 24 { return nil }
  for c in children(e) { if let f = find(c, depth + 1) { return f } }
  return nil
}
var tries = 0
while tries < 20 {
  if let b = find(app, 0) { exit(AXUIElementPerformAction(b, kAXPressAction as CFString) == .success ? 0 : 4) }
  usleep(500_000)
  tries += 1
}
func dump(_ e: AXUIElement, _ depth: Int) {
  if value(e, "AXRole") as? String == "AXButton" {
    FileHandle.standardError.write(Data("button: \(value(e, "AXTitle") as? String ?? "") | \(value(e, "AXDescription") as? String ?? "")\n".utf8))
  }
  if depth < 24 { for c in children(e) { dump(c, depth + 1) } }
}
dump(app, 0)
exit(1)
EOF
swiftc -O "$S/press.swift" -o "$S/press" || { echo "cannot compile the accessibility helper"; exit 2; }

evcxr_pids() { pgrep -f evcxr_jupyter | sort; }
bg_pids() { pgrep -f 'kernbook-bg-.*(main\.(py|ts|js)|/cell)' | sort; }
bg_port_open() { nc -z 127.0.0.1 "$BG_PORT" 2>/dev/null; }
# Every process of an M4 scenario: its TMPDIR is $S/t, so connection files, gonb folders, cell binaries and
# background scratch folders all show it in their command line.
m4_pids() { pgrep -f "$S/t/" | sort; }
log() { sed 's/\x1b\[[0-9;]*m//g' "$S/app.log"; }
alive() { kill -0 "$APP_PID" 2>/dev/null; }

# Starts the app on notebook $1 and records the evcxr pids that already ran.
launch() {
  sqlite3 "$DB" "UPDATE app_settings SET value='$WS/$1' WHERE key='last_notebook_path'; DELETE FROM cell_output_cache;" 2>/dev/null
  BASELINE=$(evcxr_pids)
  BG_BASELINE=$(bg_pids)
  : >"$S/app.log"
  mkdir -p "$S/t"
  if [ -n "$M4" ]; then APP_TMPDIR=$S/t; else APP_TMPDIR=${TMPDIR:-/tmp}; fi
  (cd "$S" && HOME="$S/home" XDG_CACHE_HOME="$S/home/.cache" XDG_DATA_HOME="$S/home/.local/share" \
    CARGO_HOME="${CARGO_HOME:-$REAL_HOME/.cargo}" RUSTUP_HOME="${RUSTUP_HOME:-$REAL_HOME/.rustup}" \
    GOPATH="$REAL_HOME/go" GOCACHE="$GO_CACHE" TMPDIR="$APP_TMPDIR" \
    JUPYTER_PATH="$REAL_HOME/Library/Jupyter" RUST_LOG=info PATH="$REAL_HOME/.cargo/bin:$GO_BIN:$PATH" \
    exec "$APP" >"$S/app.log" 2>&1) &
  APP_PID=$!
}

new_pids() { printf '%s\n' "$BASELINE" >"$S/baseline"; evcxr_pids | grep -vxF -f "$S/baseline"; }

new_bg_pids() { printf '%s\n' "$BG_BASELINE" >"$S/bg_baseline"; bg_pids | grep -vxF -f "$S/bg_baseline"; }

click_named() { # presses the first button of the app whose accessibility title, description or text is $1
  "$S/press" "$APP_PID" "$1" >/dev/null 2>&1
}

start_bg() { # presses Start in the Pinned bar and waits up to 20 s for the task to listen
  front || return 1
  click_named Start || { echo "     could not press Start in the Pinned bar"; return 1; }
  n=0
  while [ $n -lt $BG_TRIES ]; do bg_port_open && return 0; sleep 0.5; n=$((n + 1)); done
  echo "     the background task never listened on $BG_PORT"
  return 1
}

wait_window() { # up to 30 s for the app's window, then a pause for the notebook to render
  n=0
  while [ $n -lt 60 ]; do
    [ "$(osascript -e "tell application \"System Events\" to count windows of (first process whose unix id is $APP_PID)" 2>/dev/null)" -ge 1 ] 2>/dev/null && { sleep 4; return 0; }
    alive || return 1; sleep 0.5; n=$((n + 1))
  done
  return 1
}

wait_m4_process() { # up to 60 s for a process of this scenario whose command line matches $1
  n=0
  while [ $n -lt 120 ]; do pgrep -f "$S/t/.*$1|$1.*$S/t/" >/dev/null && return 0; alive || return 1; sleep 0.5; n=$((n + 1)); done
  return 1
}

wait_warm() { # up to 40 s for the pool's "rust kernel warm" log line
  n=0
  while [ $n -lt 80 ]; do log | grep -q "rust kernel warm" && return 0; alive || return 1; sleep 0.5; n=$((n + 1)); done
  return 1
}

front() { # brings the app forward (a few tries: another app may take focus back) and refuses to type anywhere else
  tries=0
  while [ $tries -lt 5 ]; do
    osascript -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $APP_PID) to true" >/dev/null
    sleep 0.7
    now=$(osascript -e 'tell application "System Events" to return unix id of first process whose frontmost is true')
    [ "$now" = "$APP_PID" ] && return 0
    tries=$((tries + 1))
  done
  echo "app is not frontmost (pid $now): not sending keys"
  return 1
}

# Aborts the whole run unless the app under test is the frontmost process: a synthetic click or key must never reach
# another window. Called right before each one.
assert_front() {
  now=$(osascript -e 'tell application "System Events" to return unix id of first process whose frontmost is true' 2>/dev/null)
  [ "$now" = "$APP_PID" ] && return 0
  echo "ABORT: kernbook (pid $APP_PID) is not frontmost (pid ${now:-unknown}); no synthetic input sent"
  FAILED=1
  if alive; then kill -KILL "$APP_PID"; fi
  rm -rf "$S"
  exit 3
}

click_cell() {
  pos=$(osascript -e "tell application \"System Events\" to tell (first process whose unix id is $APP_PID) to set {px, py} to position of window 1" -e 'return (px as text) & "," & (py as text)')
  x=${pos%%,*}; y=${pos##*,}
  assert_front
  "$S/click" $((x + CELL_DX)) $((y + CELL_DY))
  sleep 0.6
}

run_cell() { # focus the cell and press Cmd+Return
  front || return 1
  click_cell
  assert_front
  osascript -e 'tell application "System Events" to key code 36 using command down'
}

confirm_quit() { # the in-app "Quit kernbook?" dialog opens on Cancel: Tab moves to Quit, Return presses it
  sleep "${CONFIRM_DELAY:-1.5}"
  alive || return 0 # nothing left to confirm: the app quit without asking
  assert_front
  osascript -e 'tell application "System Events" to key code 48' -e 'delay 0.4' -e 'tell application "System Events" to key code 36'
}

quit_cmd_q() { front && assert_front && osascript -e 'tell application "System Events" to keystroke "q" using command down' && confirm_quit; }

quit_red_button() { # the window's own close button, pressed through accessibility
  front && assert_front && osascript -e "tell application \"System Events\" to tell (first process whose unix id is $APP_PID) to click button 1 of window 1" && confirm_quit
}

# Waits for the app to exit, then judges the evcxr processes that appeared after the launch.
verdict() { # $1 = scenario id
  n=0
  while [ $n -lt 20 ] && alive; do sleep 0.5; n=$((n + 1)); done
  if alive; then echo "FAIL $1: the app is still running 10 s after the quit"; log | tail -8; FAILED=1; return; fi
  sleep 3
  bad=0
  if [ -n "$BG_USED" ]; then
    bgleft=$(new_bg_pids)
    if bg_port_open || [ -n "$bgleft" ]; then
      echo "FAIL $1: background task left behind (port $BG_PORT open: $(bg_port_open && echo yes || echo no), pids: $(echo $bgleft))"
      bad=1
    fi
  fi
  left=$(new_pids)
  if [ -n "$left" ]; then
    echo "FAIL $1: evcxr_jupyter left running:"; ps -o pid=,ppid=,pgid=,pcpu=,command= -p "$(echo "$left" | paste -sd, -)" | cut -c1-110
    log | grep -E "panicked|no reactor" | head -2
    bad=1
  fi
  if [ -n "$M4" ]; then
    m4left=$(m4_pids)
    if [ -n "$m4left" ]; then
      echo "FAIL $1: deno, gonb, gopls or a Go/Deno background process left running:"
      ps -o pid=,ppid=,pgid=,command= -p "$(echo "$m4left" | paste -sd, -)" | cut -c1-150
      bad=1
    fi
  fi
  if [ $bad = 0 ]; then
    echo "PASS $1: app exited, no evcxr_jupyter left${M4:+, no deno, gonb, gopls or Go/Deno background process left}${BG_USED:+, background task gone and port $BG_PORT free}"
  else
    FAILED=1
  fi
}

reset() { # ends only what this run started: the app and the evcxr processes that were not there before
  if alive; then kill -KILL "$APP_PID"; fi
  wait "$APP_PID" 2>/dev/null
  for pid in $(new_pids) $(new_bg_pids) $(m4_pids); do kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null; done
  BG_USED=
  M4=
  BG_TRIES=40
  BG_PORT=$PY_PORT
  sleep 1
}

for id in $WANT; do
  case $id in
    EXIT-1) launch run.md; wait_warm && run_cell && sleep 6; quit_cmd_q ;;
    EXIT-2) launch run.md; wait_warm && run_cell && sleep 6; quit_red_button ;;
    EXIT-3) launch run.md; wait_warm; quit_cmd_q ;;
    EXIT-4 | EXIT-5 | EXIT-8)
      launch loop.md
      wait_warm && run_cell && sleep 6
      busy=$(top -l 2 -s 1 -stats pid,cpu,command 2>/dev/null | awk '/evcxr_jupyter/ && $2 > 50 {print $1}' | tail -1)
      [ -n "$busy" ] || { echo "FAIL $id: no busy worker after running loop {}"; FAILED=1; reset; continue; }
      echo "     worker $busy busy: $(ps -o pid=,ppid=,pgid= -p "$busy")"
      case $id in EXIT-4) quit_cmd_q ;; EXIT-5) quit_red_button ;; *) kill -TERM "$APP_PID" ;; esac ;;
    EXIT-6)
      # The quit has to land before the "rust kernel warm" line: start it as soon as the kernel process exists.
      tries=0
      while [ $tries -lt 5 ]; do
        launch run.md
        n=0; while [ $n -lt 200 ] && [ -z "$(new_pids)" ]; do sleep 0.1; n=$((n + 1)); done
        CONFIRM_DELAY=0.5 quit_cmd_q
        if log | grep -q "rust kernel warm"; then reset; tries=$((tries + 1)); continue; fi
        echo "     quit confirmed while the slot was still warming"
        break
      done
      [ $tries -lt 5 ] || { echo "FAIL EXIT-6: could not land the quit before the slot was Warm in 5 tries"; FAILED=1; continue; } ;;
    EXIT-7) launch run.md; wait_warm; kill -TERM "$APP_PID" ;;
    EXIT-9 | EXIT-10 | EXIT-11)
      launch bg.md
      BG_USED=1
      wait_warm
      start_bg || { echo "FAIL $id: the background task did not start"; FAILED=1; reset; continue; }
      case $id in
        EXIT-9) # closing the notebook alone must stop the task while the app keeps running
          click_named "Close notebook" || { echo "FAIL $id: could not press Close notebook"; FAILED=1; reset; continue; }
          n=0; while [ $n -lt 20 ] && bg_port_open; do sleep 0.5; n=$((n + 1)); done
          bg_port_open && { echo "FAIL $id: port $BG_PORT still open 10 s after closing the notebook"; FAILED=1; reset; continue; }
          kill -TERM "$APP_PID" ;;
        EXIT-10) quit_cmd_q ;;
        *) kill -TERM "$APP_PID" ;;
      esac ;;
    EXIT-12 | EXIT-13)
      M4=1
      case $id in EXIT-12) launch deno.md; busy_cmd='deno jupyter --kernel' ;; *) launch gonb.md; busy_cmd='gonb_[0-9a-f]*/gonb_[0-9a-f]*' ;; esac
      wait_window || { echo "FAIL $id: the app window never appeared"; FAILED=1; reset; continue; }
      run_cell || { echo "FAIL $id: could not run the cell"; FAILED=1; reset; continue; }
      # Deno: the kernel is up and spinning. Go: gonb has compiled the cell and its binary runs.
      wait_m4_process "$busy_cmd" || { echo "FAIL $id: no running process matching $busy_cmd"; log | tail -5; FAILED=1; reset; continue; }
      sleep 2
      echo "     running: $(m4_pids | wc -l | tr -d ' ') processes ($(ps -o comm= -p "$(m4_pids | paste -sd, -)" | xargs -n1 basename | sort -u | paste -sd' ' -))"
      case $id in EXIT-12) kill -TERM "$APP_PID" ;; *) quit_cmd_q ;; esac ;;
    EXIT-14 | EXIT-15)
      M4=1
      BG_USED=1
      BG_PORT=$M4_PORT
      BG_TRIES=120
      case $id in EXIT-14) launch denobg.md ;; *) launch gobg.md ;; esac
      wait_window || { echo "FAIL $id: the app window never appeared"; FAILED=1; reset; continue; }
      start_bg || { echo "FAIL $id: the background task did not start"; FAILED=1; reset; continue; }
      echo "     running: $(m4_pids | wc -l | tr -d ' ') processes, port $BG_PORT open"
      case $id in EXIT-14) kill -TERM "$APP_PID" ;; *) quit_cmd_q ;; esac ;;
    *) echo "unknown scenario $id"; continue ;;
  esac
  verdict "$id"
  reset
done

rm -rf "$S"
exit $FAILED
