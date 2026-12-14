#!/bin/sh
# Release-hygiene gates that fail the build. Run from anywhere: scripts/check-hygiene.sh [--tree]
#   (default) source greps, no toolchain needed
#   --tree    also checks the WebDriver plugins are absent from the release dependency tree (needs cargo)
set -u
cd "$(dirname "$0")/.."

fail=0
src="crates apps/desktop/src-tauri/src"

# gate <name> <pattern> <paths...>: fails when the extended regex matches. Lines that assert the absence
# of a name (assert, contains) or are comments are ignored; tests/ folders are skipped so they may state the rule.
gate() {
  name=$1 pattern=$2
  shift 2
  hits=$(grep -rnE --exclude-dir=tests --include='*.rs' --include='*.toml' --include='*.yml' -e "$pattern" "$@" 2>/dev/null \
    | grep -vE '^[^:]+:[0-9]+:\s*(//|#)|assert|contains' || true)
  if [ -n "$hits" ]; then
    echo "FAIL $name"
    echo "$hits"
    fail=1
  else
    echo "ok   $name"
  fi
}

gate "no sccache or RUSTC_WRAPPER (incompatible with evcxr dylib mode)" 'sccache|RUSTC_WRAPPER' $src .github/workflows
gate "no std::env::set_var / remove_var" 'env::(set_var|remove_var)' $src
gate "no plaintext secrets" 'BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}' $src apps/desktop/src packages/ui/src docs README.md

if [ "${1:-}" = "--tree" ]; then
  # A release build enables no feature, so the tree must hold neither WebDriver plugin.
  tree() { cargo tree --locked -p kernbook-app -e normal,build --target all "$@"; }
  if ! default_tree=$(tree); then
    echo "FAIL cargo tree failed (is Cargo.lock in sync with the manifests?)"
    exit 1
  fi
  if echo "$default_tree" | grep -E 'tauri-plugin-wdio'; then
    echo "FAIL a WebDriver plugin is in the default (release) dependency tree"
    fail=1
  else
    echo "ok   no WebDriver plugin in the release dependency tree"
  fi
  # Positive control: the e2e feature must pull them in, or the check above proves nothing.
  if grep -q '^e2e *=' apps/desktop/src-tauri/Cargo.toml; then
    if tree --features e2e | grep -q 'tauri-plugin-wdio-webdriver'; then
      echo "ok   the e2e feature does pull the plugins in"
    else
      echo "FAIL the e2e feature does not pull tauri-plugin-wdio-webdriver in"
      fail=1
    fi
    if grep -qE '^default *=.*e2e' apps/desktop/src-tauri/Cargo.toml; then
      echo "FAIL e2e is a default feature"
      fail=1
    fi
  else
    echo "note no e2e feature in apps/desktop/src-tauri/Cargo.toml yet; the E2E build cannot run"
  fi
fi

exit $fail
