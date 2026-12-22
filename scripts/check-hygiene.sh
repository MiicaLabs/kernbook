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

# ui_gate <name> <pattern>: the same for the UI sources. Only the shadcn primitives (primitives/) and the design
# kit (kit/) may hold visual values; every other component takes them from there, so a look changes in one place.
ui="packages/ui/src apps/desktop/src"
ui_gate() {
  name=$1 pattern=$2
  hits=$(grep -rnE --include='*.tsx' --include='*.ts' --exclude='*.test.ts' --exclude='*.test.tsx' \
    --exclude-dir=primitives --exclude-dir=kit -e "$pattern" $ui 2>/dev/null \
    | grep -vE '^[^:]+:[0-9]+:\s*(//|\*|/\*)' || true)
  if [ -n "$hits" ]; then
    echo "FAIL $name"
    echo "$hits"
    fail=1
  else
    echo "ok   $name"
  fi
}

ui_gate "UI: text sizes come from the type-* scale, not text-[..] or text-xs/sm/base/lg/xl" \
  '(^|[" `{:])text-(\[[0-9.]+(px|rem|em)\]|xs|sm|base|lg|[2-9]?xl)([" `}]|$)'
ui_gate "UI: no arbitrary radius, tracking, line height, shadow or font weight" \
  '(rounded(-[trblxyse]{1,2})?|tracking|leading|shadow|font)-\[[^]]+\]'
ui_gate "UI: colours come from the theme tokens, not hex, rgb() or the Tailwind palette" \
  '(bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|divide)-(\[(#|rgb|hsl)|(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3})'
ui_gate "UI: no arbitrary values read from CSS variables ([var(--..)] or [prop:..]); name a token in tokens.css" \
  '(-\[var\(|\[(font-family|color|background|border-color|box-shadow|font-size|line-height|letter-spacing|border-radius):)'
ui_gate "UI: Button, Badge and Toaster come from the kit, which adds Kernbook's variants to the shadcn ones" \
  'from "(\./|(\.\./)+)primitives/(button|badge|sonner)"'
ui_gate "UI: no npm package named cn (a shadcn registry quirk); cn() lives in lib/utils" \
  'from "cn"'

# One concern per file: a UI source over 300 lines mixes several and is split (hooks, sub-components, data).
# The shadcn primitives, the i18n dictionaries and tests are exempt.
max_lines=300
big=$(find $ui \( -name '*.ts' -o -name '*.tsx' \) ! -name '*.test.ts' ! -name '*.test.tsx' \
  ! -path '*/primitives/*' ! -path '*/i18n/*' -exec wc -l {} + 2>/dev/null \
  | awk -v max=$max_lines '$2 != "total" && $1 > max { print $2 ": " $1 " lines" }')
if [ -n "$big" ]; then
  echo "FAIL UI: no source file over $max_lines lines"
  echo "$big"
  fail=1
else
  echo "ok   UI: no source file over $max_lines lines"
fi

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
