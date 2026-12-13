#!/bin/sh
# Builds a debug kernbook.app, then runs it the way Finder would on a Mac with nothing installed:
# an empty HOME (no ~/.cargo, no ~/Library/Jupyter, fresh app data) and a minimal PATH.
# KERNBOOK_CLEAN_HOME=<dir> reuses a HOME from an earlier run; KERNBOOK_SKIP_BUILD=1 skips the build.
set -eu
cd "$(dirname "$0")/.."

if [ -z "${KERNBOOK_SKIP_BUILD:-}" ]; then
  pnpm install --frozen-lockfile
  scripts/fetch-sidecars.sh
  cargo tauri build --debug --bundles app
fi

target=$(cargo metadata --no-deps --format-version 1 | python3 -c 'import sys, json; print(json.load(sys.stdin)["target_directory"])')
bin="$target/debug/bundle/macos/kernbook.app/Contents/MacOS/kernbook-app"
[ -x "$bin" ] || { echo "missing $bin" >&2; exit 1; }

home=${KERNBOOK_CLEAN_HOME:-$(mktemp -d)}
echo "HOME=$home"

# The app always adds these folders to its PATH, so anything installed there is still found.
for tool in rustc rustup cargo evcxr_jupyter jupyter; do
  for dir in /opt/homebrew/bin /usr/local/bin; do
    [ -x "$dir/$tool" ] && echo "warning: $dir/$tool is installed and will be found" >&2
  done
done

exec env -i HOME="$home" PATH=/usr/bin:/bin "$bin"
