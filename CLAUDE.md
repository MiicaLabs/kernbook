# Kernbook

## Branch names

Always `<type>/<description-kebab-case>`, e.g. `feat/output-cache-and-recents`. Never put a batch or phase number in it (`p1`, `p2`, `p3`, `p3a`…): describe the change itself.

## GitHub conventions

- **Issues**: clean English title, no bracketed tag (`[...]`) and no `P1`/`P2`/`P3` code in the title or body. Metadata lives in labels: `bug` / `enhancement`; `severity: severe` / `severity: moderate` / `severity: minor`; `ui` / `runtime` / `security` / `polish`.
- **Commits**: atomic Conventional Commits, no AI co-author line.
- **Pull requests**:
  - Conventional Commit title, no `[...]` tag.
  - Link every related issue in the body, one keyword per line: `Fixes #<id>` (closes at merge) or `Refs #<id>` (partial link). Never `Fixes #8, #9`.
  - Follow `.github/pull_request_template.md`: factual summary, scope, known limits, and test boxes ticked only for what was actually run.

## UI components: shadcn/ui first

Before creating or changing a UI component in `packages/ui`, read the `shadcn` skill, check `packages/ui/src/primitives` for what is already installed, and search the shadcn registry (`pnpm dlx shadcn@latest search`, `docs <component>`).

- Never rebuild by hand a primitive shadcn/ui already provides (button, dialog, command palette, dropdown menu, select, tabs, badge, tooltip, switch, table, toast…). Compose the shadcn component.
- A shadcn component missing from the repo is added with `pnpm ui:add <component>`, then reviewed so it keeps the Quiet Studio tokens (`--qs-*`).
- A hand-written component is for what shadcn has no equivalent of: the CodeMirror editor, `BrandMonogram`, the notebook layout.

## Before any push

Read `.github/workflows/*` again and run the local equivalent of every job. The CI is the reference, not this list:

- `cargo fmt --all -- --check`
- `cargo clippy --workspace --all-targets -- -D warnings` (never `--all-features`: `jupyter-zmq-client` has mutually exclusive features)
- `cargo test --workspace`
- `cargo deny check` (advisories, bans, licenses, sources)
- `pnpm install --frozen-lockfile`, then `pnpm typecheck` and `pnpm build:desktop`
- `Cargo.lock` and `pnpm-lock.yaml` must be in sync with the manifests and committed.

## After any push

A push is not done until the CI is green. Follow the real run on GitHub:

1. `gh pr checks --watch`, or `gh run list` then `gh run watch <id>`, until every job completes.
2. On a failure, read `gh run view <id> --log-failed`, fix the cause, re-run the failing check locally, commit, push again and watch again.
3. Repeat until all jobs pass. Never report a push as finished while a job is red or still running.
