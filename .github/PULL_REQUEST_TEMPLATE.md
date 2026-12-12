## Summary

<!-- Factual summary: what changed and why, the scope, and the known limits. -->

## Linked issues

<!-- One keyword per line: `Fixes #<id>` closes the issue at merge, `Refs #<id>` only links it. -->

Fixes #

## Checks

- [ ] `cargo fmt --all -- --check`
- [ ] `cargo clippy --workspace --all-targets -- -D warnings`
- [ ] `cargo test --workspace`
- [ ] `tsc --noEmit` in `packages/ui` and `apps/desktop`

## Manual test

- [ ] Tried it in `cargo tauri dev` (list the scenario ids run from `docs/manual-e2e.md`, or why it does not apply)
