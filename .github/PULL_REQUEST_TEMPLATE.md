## Summary

<!-- What changed and why. Link the issue if there is one. -->

## Checks

- [ ] `cargo fmt --all -- --check`
- [ ] `cargo clippy --workspace --all-targets -- -D warnings`
- [ ] `cargo test --workspace`
- [ ] `tsc --noEmit` in `packages/ui` and `apps/desktop`

## Manual test

- [ ] Tried it in `cargo tauri dev` (list the scenario ids run from `docs/manual-e2e.md`, or why it does not apply)
