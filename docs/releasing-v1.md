# Releasing kernbook 1.0

This is the runbook for cutting a release with `.github/workflows/release.yml`. Run the one-time setup once, then repeat the dry run and the tag steps for every release.

All commands assume the GitHub CLI (`gh`) is signed in as an owner of the `MiicaLabs` organization.

## What the workflow does

A push of a tag `vX.Y.Z`, or a manual run, goes through five jobs:

| Job | What it does |
|-----|--------------|
| `gate` | Checks that the tag matches every version in the repository, then runs `scripts/check-hygiene.sh --tree`, `cargo deny check`, `pnpm typecheck`, the UI tests and `cargo test --workspace`. |
| `macos` | Builds a universal `.app` and `.dmg`, runs `codesign --verify --deep --strict` and checks the binary has no WebDriver plugin. Signs and notarizes only if the Apple secrets exist. |
| `linux` | Builds the `.deb` and the `.AppImage`, then checks both contain the app, `uv` and `evcxr_jupyter`. |
| `publish` | Writes `SHA256SUMS.txt` over every file and creates the GitHub Release, with the matching `CHANGELOG.md` section as its "What's changed" notes. Skipped on a dry run. |
| `homebrew` | Rewrites `Casks/kernbook.rb` in `miicalabs/homebrew-tap`. Skipped on a dry run, for pre-release tags and when `HOMEBREW_TAP_TOKEN` is not set. Homebrew versions that ship `brew trust` require trusting third-party taps with `brew trust --cask miicalabs/tap/kernbook` before install or upgrade. |

The shipped bundles use the default Cargo features, so DuckDB is compiled into the app. Only the `gate` tests link a prebuilt `libduckdb`, as `ci.yml` does.

A tag with a suffix (`v1.0.0-rc.1`) is published as a pre-release and never updates the Homebrew cask.

## One-time setup

### 1. GitHub OAuth App for the sign-in

The in-app GitHub sign-in uses the Device Flow, which needs an OAuth client id compiled into the build.

1. Open the `MiicaLabs` organization, then Settings, Developer settings, OAuth Apps, New OAuth App.
2. Application name `kernbook`, homepage URL `https://github.com/MiicaLabs/kernbook`. The authorization callback URL is required by the form but unused by the Device Flow; use the homepage URL again.
3. Register the application, then tick **Enable Device Flow** and save.
4. Copy the Client ID. Do not generate a client secret: the Device Flow does not use one, and the client id is not a secret.
5. Store the client id as a repository variable, not a secret:

   ```sh
   gh variable set KERNBOOK_GITHUB_CLIENT_ID --repo MiicaLabs/kernbook --body "<client id>"
   ```

The workflow passes the variable to the macOS and Linux builds. If it is empty the builds still succeed, and the app shows the GitHub sign-in as not configured while the `gh` and native Git paths keep working.

### 2. Homebrew tap token

The tap repository `miicalabs/homebrew-tap` must exist and have a default branch.

1. Open github.com, Settings, Developer settings, Personal access tokens, Fine-grained tokens, Generate new token.
2. Resource owner `MiicaLabs`. Repository access: only `homebrew-tap`. Permissions: Contents, Read and write. Nothing else.
3. Set an expiry date you will remember, and store the token:

   ```sh
   gh secret set HOMEBREW_TAP_TOKEN --repo MiicaLabs/kernbook
   ```

   `gh` asks for the value on stdin, so it never enters your shell history.

Without this secret the `homebrew` job logs a notice and does nothing. You then update the cask by hand.

## Every release

### 1. Run a dry run

A manual run builds and checks everything, then uploads the final files as a workflow artifact. It creates no release and does not touch the tap. A workflow with a `workflow_dispatch` trigger has to be on the default branch before it can be run, so merge the workflow change to `main` first.

```sh
gh workflow run release.yml --repo MiicaLabs/kernbook --ref main -f dry_run=true
gh run list --repo MiicaLabs/kernbook --workflow release.yml --limit 1
gh run watch <run id> --repo MiicaLabs/kernbook --exit-status
```

When it is green, download and inspect the files:

```sh
gh run download <run id> --repo MiicaLabs/kernbook --name release-files --dir dry-run
cat dry-run/SHA256SUMS.txt
ls dry-run
```

You should see `kernbook_<version>_universal.dmg`, `kernbook_<version>_amd64.deb`, `kernbook_<version>_amd64.AppImage` and `SHA256SUMS.txt`.

On a dry run from a branch the version check is skipped, because there is no tag to compare with.

### 2. Bump the version

The version lives in four places, and the `gate` job fails if any of them differs from the tag. The root `package.json` has no version.

| File | Field |
|------|-------|
| `Cargo.toml` | `version` under `[workspace.package]` |
| `apps/desktop/src-tauri/tauri.conf.json` | `version` |
| `apps/desktop/package.json` | `version` |
| `packages/ui/package.json` | `version` |

```sh
V=1.0.0
sed -i '' "s/^version = \".*\"/version = \"$V\"/" Cargo.toml
sed -i '' "s/\"version\": \"[^\"]*\"/\"version\": \"$V\"/" \
  apps/desktop/src-tauri/tauri.conf.json apps/desktop/package.json packages/ui/package.json
cargo update --workspace
git diff --stat
```

On Linux use `sed -i` without the empty `''`. `cargo update --workspace` refreshes the workspace crate versions in `Cargo.lock`. The diff should touch only those five files, plus `CHANGELOG.md` once you move the `Unreleased` entries under a `## [1.0.0]` heading with the date.

Commit the change and merge it to `main` through the usual pull request.

### 3. Tag and push

```sh
git checkout main && git pull
git tag -a v1.0.0 -m "kernbook 1.0.0"
git push origin v1.0.0
gh run watch --repo MiicaLabs/kernbook --exit-status
```

The tag push starts the real run. If a job fails before `publish`, nothing is released: fix the cause, delete the tag with `git push origin :refs/tags/v1.0.0` and `git tag -d v1.0.0`, and tag again. If the release exists but is wrong, remove it with `gh release delete v1.0.0 --repo MiicaLabs/kernbook --cleanup-tag` and start over.

### 4. Verify the release

Download the files from the release page and check them against the published sums:

```sh
gh release download v1.0.0 --repo MiicaLabs/kernbook --dir v1.0.0
cd v1.0.0
shasum -a 256 -c SHA256SUMS.txt        # macOS; use sha256sum -c on Linux
```

Every line must report `OK`. Open the release page and confirm the "What's changed" section matches the version section in `CHANGELOG.md`, then check the Homebrew path on a Mac:

```sh
brew update
brew trust --cask miicalabs/tap/kernbook
brew install --cask miicalabs/tap/kernbook
brew audit --cask --online miicalabs/tap/kernbook
```

The Homebrew cask clears the quarantine flag during install and upgrade. If the app is still refused at the first launch (the default for an unsigned build), run `xattr -dr com.apple.quarantine /Applications/kernbook.app`. Open the app, then Settings, About, and confirm the version shown is `1.0.0`.

On Linux, install the `.deb` with `sudo apt install ./kernbook_1.0.0_amd64.deb` or run the `.AppImage` after `chmod +x`, and check the app starts.

## Optional: sign and notarize on macOS

The first releases are unsigned. When you have an Apple Developer ID, add these repository secrets. The workflow switches to the signed path as soon as `APPLE_CERTIFICATE` is set, and it never prints any of them.

| Secret | Value |
|--------|-------|
| `APPLE_CERTIFICATE` | The Developer ID Application certificate exported as `.p12`, base64 encoded |
| `APPLE_CERTIFICATE_PASSWORD` | The password chosen when exporting the `.p12` |
| `APPLE_SIGNING_IDENTITY` | For example `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID` | The Apple ID used for notarization |
| `APPLE_PASSWORD` | An app-specific password for that Apple ID |
| `APPLE_TEAM_ID` | The ten-character team id |

```sh
base64 -i developer-id.p12 | gh secret set APPLE_CERTIFICATE --repo MiicaLabs/kernbook
gh secret set APPLE_CERTIFICATE_PASSWORD --repo MiicaLabs/kernbook
gh secret set APPLE_SIGNING_IDENTITY --repo MiicaLabs/kernbook
gh secret set APPLE_ID --repo MiicaLabs/kernbook
gh secret set APPLE_PASSWORD --repo MiicaLabs/kernbook
gh secret set APPLE_TEAM_ID --repo MiicaLabs/kernbook
```

With the secrets set, the `macos` job signs, notarizes, then also runs `spctl --assess` and `xcrun stapler validate` on the app, and the release notes drop the quarantine instructions. The cask rendered for a signed release omits the `postflight_steps` quarantine clearing and the unsigned-build `caveats`.

Run a dry run after adding the secrets and before the next tag, to confirm notarization works.
