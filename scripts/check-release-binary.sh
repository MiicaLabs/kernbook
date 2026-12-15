#!/bin/sh
# Fails when a built release binary carries the WebDriver plugins' markers.
# Usage: scripts/check-release-binary.sh [binary]   (default: the newest target/**/release/kernbook-app)
set -eu
cd "$(dirname "$0")/.."

bin=${1:-$(find target -path '*/release/kernbook-app' -type f -print0 2>/dev/null | xargs -0 ls -t 2>/dev/null | head -n 1)}
[ -n "$bin" ] && [ -f "$bin" ] || { echo "no release binary found (build first, or pass its path)"; exit 2; }

if grep -aE 'TAURI_WEBDRIVER_PORT|tauri-plugin-wdio|wdioTauri' "$bin" | head -n 3 | grep -q .; then
  echo "FAIL $bin contains WebDriver plugin markers"
  exit 1
fi
echo "ok   $bin has no WebDriver plugin markers"
