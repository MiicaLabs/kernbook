//! Per-notebook package environments for Python, JavaScript/TypeScript and Go.
//!
//! Every notebook gets its own folder under the app's data directory (`packages/<hash>`), so a notebook's
//! packages never reach the notebook file, the workspace or another notebook. Installs run only the
//! fixed commands below, without a shell and never with lifecycle scripts, and the caller decides when
//! they may run (never in Restricted Mode). Rust dependencies need no install: EvCxR and the background
//! runner read them straight from the dependency list.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use kernbook_core::{Dependency, DependencyLanguage};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::Command;
use tokio::sync::{Notify, mpsc};

use crate::toolpath::{command, is_executable};

/// An install that takes longer than this is stopped.
const INSTALL_TIMEOUT: Duration = Duration::from_secs(15 * 60);
/// Output lines kept for the log of an ecosystem.
const LOG_LINES: usize = 200;
/// Environment variable naming the folder of the notebook's JavaScript packages.
pub const JS_DIR_ENV: &str = "KERNBOOK_JS_DIR";
const FINGERPRINT_FILE: &str = ".fingerprint";

/// The package worlds a notebook can have. `js` covers JavaScript and TypeScript.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Ecosystem {
    Python,
    Js,
    Go,
    Rust,
}

impl Ecosystem {
    pub const ALL: [Ecosystem; 4] = [Self::Python, Self::Js, Self::Go, Self::Rust];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Python => "python",
            Self::Js => "js",
            Self::Go => "go",
            Self::Rust => "rust",
        }
    }

    pub fn of(language: DependencyLanguage) -> Self {
        match language {
            DependencyLanguage::Python => Self::Python,
            DependencyLanguage::Js | DependencyLanguage::Ts => Self::Js,
            DependencyLanguage::Go => Self::Go,
            DependencyLanguage::Rust => Self::Rust,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InstallState {
    Idle,
    Installing,
    Ready,
    Error,
}

/// What the Packages panel shows for one ecosystem.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EcosystemStatus {
    pub ecosystem: String,
    pub state: InstallState,
    pub message: Option<String>,
    pub log: Vec<String>,
}

impl EcosystemStatus {
    pub fn new(ecosystem: Ecosystem, state: InstallState) -> Self {
        Self {
            ecosystem: ecosystem.as_str().into(),
            state,
            message: None,
            log: Vec::new(),
        }
    }
}

/// The package manager that installs JavaScript packages.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum JsManager {
    #[default]
    Pnpm,
    Npm,
    Bun,
    Deno,
}

impl JsManager {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "pnpm" => Some(Self::Pnpm),
            "npm" => Some(Self::Npm),
            "bun" => Some(Self::Bun),
            "deno" => Some(Self::Deno),
            _ => None,
        }
    }

    fn program(self) -> &'static str {
        match self {
            Self::Pnpm => "pnpm",
            Self::Npm => "npm",
            Self::Bun => "bun",
            Self::Deno => "deno",
        }
    }

    /// Lifecycle scripts never run: a package install must not execute package code.
    /// Pnpm, npm and bun take an explicit `--ignore-scripts`; Deno 2.9.9 (pinned in `setup.rs`) only runs
    /// npm lifecycle scripts when `--allow-scripts` is passed, and the generated `deno.json` never enables
    /// them. A test below keeps that opt-in out of Deno's arguments.
    fn args(self) -> &'static [&'static str] {
        match self {
            Self::Pnpm => &["install", "--ignore-scripts"],
            Self::Npm => &[
                "install",
                "--ignore-scripts",
                "--no-audit",
                "--no-fund",
                "--no-progress",
            ],
            Self::Bun => &["install", "--ignore-scripts"],
            Self::Deno => &["install"],
        }
    }
}

/// The notebook's own package folder: a stable name derived from its path.
pub fn notebook_root(app: &Path, notebook: &str) -> PathBuf {
    let digest = Sha256::digest(notebook.as_bytes());
    let name: String = digest.iter().take(8).map(|b| format!("{b:02x}")).collect();
    app.join("packages").join(name)
}

fn of_ecosystem(deps: &[Dependency], eco: Ecosystem) -> Vec<&Dependency> {
    deps.iter()
        .filter(|d| Ecosystem::of(d.language) == eco)
        .collect()
}

/// Changes whenever what an ecosystem has to install changes, so an unchanged manifest is never reinstalled.
pub fn fingerprint(deps: &[Dependency], eco: Ecosystem, manager: JsManager) -> String {
    let mut lines: Vec<String> = of_ecosystem(deps, eco)
        .iter()
        .map(|d| {
            format!(
                "{}|{}|{}|{}|{}",
                d.language.as_str(),
                d.effective_name(),
                d.version,
                d.extras.join(","),
                d.registry.as_deref().unwrap_or_default()
            )
        })
        .collect();
    lines.sort();
    if eco == Ecosystem::Js {
        lines.push(format!("manager|{}", manager.program()));
    }
    let digest = Sha256::digest(lines.join("\n").as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// The environment a kernel or background task of this notebook starts with. Not secret.
/// Python sees the notebook's `site` folder, Go resolves modules from the notebook's own cache, and the
/// Deno kernel starts in the folder whose `deno.json` and `node_modules` hold the JavaScript packages.
pub fn environment(app: &Path, notebook: &str, deps: &[Dependency]) -> Vec<(String, String)> {
    let root = notebook_root(app, notebook);
    let mut env = Vec::new();
    if !of_ecosystem(deps, Ecosystem::Python).is_empty() {
        env.push((
            "PYTHONPATH".into(),
            root.join("python/site").to_string_lossy().into_owned(),
        ));
    }
    if !of_ecosystem(deps, Ecosystem::Js).is_empty() {
        env.push((
            JS_DIR_ENV.into(),
            root.join("js").to_string_lossy().into_owned(),
        ));
    }
    if !of_ecosystem(deps, Ecosystem::Go).is_empty() {
        env.push((
            "GOMODCACHE".into(),
            root.join("go/mod").to_string_lossy().into_owned(),
        ));
    }
    env
}

/// `name[extras]` plus its version constraint, as `uv pip install` reads it.
fn python_spec(dep: &Dependency) -> String {
    let extras = if dep.extras.is_empty() {
        String::new()
    } else {
        format!("[{}]", dep.extras.join(","))
    };
    let version = dep.version.trim();
    let constraint = if version.is_empty() || version == "latest" {
        String::new()
    } else if version.starts_with(|c: char| c.is_ascii_digit()) {
        format!("=={version}")
    } else {
        version.to_owned()
    };
    format!("{}{extras}{constraint}", dep.name)
}

/// `package.json` for the notebook's JavaScript packages.
fn package_json(deps: &[&Dependency]) -> String {
    let mut map = serde_json::Map::new();
    for dep in deps {
        let version = dep.version.trim();
        let version = if version.is_empty() {
            "latest"
        } else {
            version
        };
        map.insert(dep.name.clone(), version.into());
    }
    let doc = serde_json::json!({ "private": true, "dependencies": map });
    format!("{doc:#}\n")
}

/// `.npmrc`: scripts stay off, and a custom registry applies to its package (to its scope when it has one).
fn npmrc(deps: &[&Dependency]) -> String {
    let mut text = String::from("ignore-scripts=true\n");
    for dep in deps {
        let Some(registry) = dep.registry.as_deref() else {
            continue;
        };
        match dep.name.strip_prefix('@').and_then(|n| n.split_once('/')) {
            Some((scope, _)) => text.push_str(&format!("@{scope}:registry={registry}\n")),
            None => text.push_str(&format!("registry={registry}\n")),
        }
    }
    text
}

/// A Go module requirement for `go get`: `latest` when no version is pinned.
fn go_requirement(dep: &Dependency) -> String {
    let version = if dep.version.is_empty() {
        "latest"
    } else {
        dep.version.as_str()
    };
    format!("{}@{version}", dep.effective_name())
}

/// Removes a folder whose files may be read-only (Go's module cache is).
fn remove_dir(path: &Path) {
    if !path.exists() {
        return;
    }
    // Best effort: `chmod -R u+w` makes the module cache removable.
    let _ = std::process::Command::new("/bin/chmod")
        .args(["-R", "u+w"])
        .arg(path)
        .status();
    let _ = std::fs::remove_dir_all(path);
}

fn signal_group(pid: u32, signal: i32) {
    let Ok(pid) = i32::try_from(pid) else { return };
    // SAFETY: `kill` takes plain integers; a negative pid addresses the process group.
    unsafe {
        libc::kill(-pid, signal);
    }
}

fn pump(stream: impl AsyncRead + Unpin + Send + 'static, tx: mpsc::UnboundedSender<String>) {
    tokio::spawn(async move {
        let mut lines = BufReader::new(stream).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if tx.send(line).is_err() {
                return;
            }
        }
    });
}

/// Runs `cmd` without a shell in its own process group, collecting its output; cancelling or the time
/// limit ends the whole group.
async fn run_logged(
    mut cmd: Command,
    cancel: &Notify,
    log: &mut Vec<String>,
) -> Result<(), String> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .process_group(0);
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("could not start the installer: {e}"))?;
    let pid = child.id();
    let (tx, mut rx) = mpsc::unbounded_channel();
    if let Some(out) = child.stdout.take() {
        pump(out, tx.clone());
    }
    if let Some(err) = child.stderr.take() {
        pump(err, tx.clone());
    }
    drop(tx);
    let mut note = |line: String| {
        if log.len() == LOG_LINES {
            log.remove(0);
        }
        log.push(line);
    };
    let run = async {
        while let Some(line) = rx.recv().await {
            note(line);
        }
        child.wait().await
    };
    let outcome = tokio::select! {
        biased;
        () = cancel.notified() => Err("cancelled".to_owned()),
        waited = tokio::time::timeout(INSTALL_TIMEOUT, run) => match waited {
            Ok(Ok(status)) if status.success() => Ok(()),
            Ok(Ok(status)) => Err(format!("the installer exited with {status}")),
            Ok(Err(e)) => Err(e.to_string()),
            Err(_) => Err("the installer took too long".to_owned()),
        },
    };
    if outcome.is_err()
        && let Some(pid) = pid
    {
        signal_group(pid, libc::SIGTERM);
        tokio::time::sleep(Duration::from_millis(300)).await;
        signal_group(pid, libc::SIGKILL);
    }
    outcome
}

/// What an install needs from the app: its data folder and the folder of the bundled `uv`.
#[derive(Debug, Clone, Copy)]
pub struct InstallContext<'a> {
    pub app: &'a Path,
    pub bin: &'a Path,
    pub notebook: &'a str,
    pub manager: JsManager,
}

async fn install_python(
    ctx: &InstallContext<'_>,
    deps: &[&Dependency],
    dir: &Path,
    cancel: &Notify,
    log: &mut Vec<String>,
) -> Result<(), String> {
    let python = crate::setup::venv_dir(ctx.app).join("bin/python");
    if !is_executable(&python) {
        return Err("The Python environment is not set up: run Auto-Configure first.".into());
    }
    if !is_executable(&ctx.bin.join("uv")) {
        return Err("uv is missing from the app: reinstall Kernbook.".into());
    }
    let site = dir.join("site");
    std::fs::create_dir_all(&site).map_err(|e| e.to_string())?;
    let mut cmd = crate::setup::uv_command(ctx.bin, ctx.app);
    cmd.args(["pip", "install", "--python"])
        .arg(&python)
        .arg("--target")
        .arg(&site)
        .args(deps.iter().map(|d| python_spec(d)));
    run_logged(cmd, cancel, log).await
}

async fn install_js(
    ctx: &InstallContext<'_>,
    deps: &[&Dependency],
    dir: &Path,
    cancel: &Notify,
    log: &mut Vec<String>,
) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("package.json"), package_json(deps)).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(".npmrc"), npmrc(deps)).map_err(|e| e.to_string())?;
    // Deno resolves bare imports through the `node_modules` the chosen manager filled.
    std::fs::write(dir.join("deno.json"), "{\"nodeModulesDir\":\"manual\"}\n")
        .map_err(|e| e.to_string())?;
    let program = ctx.manager.program();
    if crate::toolpath::find_tool(program).is_none() {
        return Err(format!("{program} was not found on this Mac."));
    }
    let mut cmd = command(program);
    cmd.args(ctx.manager.args()).current_dir(dir);
    if let Some(dir) = crate::deno::managed_deno_dir() {
        cmd.env("DENO_DIR", dir);
    }
    run_logged(cmd, cancel, log).await
}

async fn install_go(
    deps: &[&Dependency],
    dir: &Path,
    cancel: &Notify,
    log: &mut Vec<String>,
) -> Result<(), String> {
    let src = dir.join("src");
    std::fs::create_dir_all(&src).map_err(|e| e.to_string())?;
    std::fs::write(src.join("go.mod"), "module kernbookpkgs\n\ngo 1.21\n")
        .map_err(|e| e.to_string())?;
    if crate::toolpath::find_tool("go").is_none() {
        return Err("go was not found on this Mac.".into());
    }
    let mut cmd = command("go");
    cmd.arg("get")
        .args(deps.iter().map(|d| go_requirement(d)))
        .current_dir(&src)
        .env("GOMODCACHE", dir.join("mod"));
    run_logged(cmd, cancel, log).await
}

/// Brings one ecosystem up to date with `deps`. A folder whose fingerprint already matches is left alone;
/// otherwise it is emptied first, so a removed package disappears. Returns the install log.
pub async fn install(
    ctx: &InstallContext<'_>,
    eco: Ecosystem,
    deps: &[Dependency],
    force: bool,
    cancel: &Notify,
) -> Result<Vec<String>, (String, Vec<String>)> {
    let mut log = Vec::new();
    let wanted = of_ecosystem(deps, eco);
    let dir = notebook_root(ctx.app, ctx.notebook).join(eco.as_str());
    if wanted.is_empty() {
        remove_dir(&dir);
        return Ok(log);
    }
    for dep in &wanted {
        dep.validate().map_err(|e| (e, Vec::new()))?;
    }
    // Rust crates are built by EvCxR and the background runner: nothing to install ahead of time.
    if eco == Ecosystem::Rust {
        return Ok(log);
    }
    let print = fingerprint(deps, eco, ctx.manager);
    let marker = dir.join(FINGERPRINT_FILE);
    if !force && std::fs::read_to_string(&marker).is_ok_and(|saved| saved == print) {
        log.push("Already up to date.".into());
        return Ok(log);
    }
    remove_dir(&dir);
    let result = match eco {
        Ecosystem::Python => install_python(ctx, &wanted, &dir, cancel, &mut log).await,
        Ecosystem::Js => install_js(ctx, &wanted, &dir, cancel, &mut log).await,
        Ecosystem::Go => install_go(&wanted, &dir, cancel, &mut log).await,
        Ecosystem::Rust => Ok(()),
    };
    match result {
        Ok(()) => {
            std::fs::write(&marker, print).map_err(|e| (e.to_string(), log.clone()))?;
            Ok(log)
        }
        Err(message) => {
            // A half-filled folder must not look installed.
            remove_dir(&dir);
            Err((message, log))
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn dep(language: DependencyLanguage, name: &str, version: &str) -> Dependency {
        Dependency {
            language,
            name: name.into(),
            version: version.into(),
            features: Vec::new(),
            default_features: true,
            extras: Vec::new(),
            registry: None,
            module: None,
        }
    }

    #[test]
    fn each_notebook_gets_its_own_stable_folder() {
        let app = Path::new("/app");
        let a = notebook_root(app, "/w/a.md");
        assert_eq!(a, notebook_root(app, "/w/a.md"));
        assert_ne!(a, notebook_root(app, "/w/b.md"));
        assert!(a.starts_with("/app/packages"));
    }

    #[test]
    fn the_fingerprint_follows_the_manifest_not_its_order() {
        let a = dep(DependencyLanguage::Python, "requests", ">=2");
        let b = dep(DependencyLanguage::Python, "rich", "");
        let one = fingerprint(&[a.clone(), b.clone()], Ecosystem::Python, JsManager::Pnpm);
        let two = fingerprint(&[b.clone(), a.clone()], Ecosystem::Python, JsManager::Pnpm);
        assert_eq!(one, two);
        let mut changed = a.clone();
        changed.version = ">=3".into();
        assert_ne!(
            one,
            fingerprint(&[changed, b], Ecosystem::Python, JsManager::Pnpm)
        );
        // Another ecosystem's packages do not move this one.
        let go = dep(DependencyLanguage::Go, "github.com/google/uuid", "v1.6.0");
        assert_eq!(
            fingerprint(&[a.clone(), go], Ecosystem::Python, JsManager::Pnpm),
            fingerprint(&[a], Ecosystem::Python, JsManager::Npm),
        );
    }

    #[test]
    fn the_js_fingerprint_depends_on_the_package_manager() {
        let js = [dep(DependencyLanguage::Js, "zod", "^3")];
        assert_ne!(
            fingerprint(&js, Ecosystem::Js, JsManager::Pnpm),
            fingerprint(&js, Ecosystem::Js, JsManager::Npm)
        );
    }

    #[test]
    fn the_environment_only_names_ecosystems_that_have_packages() {
        let app = Path::new("/app");
        assert!(environment(app, "/w/a.md", &[]).is_empty());
        let deps = [
            dep(DependencyLanguage::Python, "requests", ""),
            dep(DependencyLanguage::Ts, "zod", ""),
            dep(DependencyLanguage::Go, "github.com/google/uuid", ""),
            dep(DependencyLanguage::Rust, "serde", "1"),
        ];
        let env = environment(app, "/w/a.md", &deps);
        let keys: Vec<_> = env.iter().map(|(k, _)| k.as_str()).collect();
        assert_eq!(keys, ["PYTHONPATH", JS_DIR_ENV, "GOMODCACHE"]);
        let rust_only = environment(app, "/w/a.md", &deps[3..]);
        assert!(rust_only.is_empty());
    }

    #[test]
    fn python_specs_read_as_pip_requirements() {
        let mut d = dep(DependencyLanguage::Python, "requests", "2.31.0");
        assert_eq!(python_spec(&d), "requests==2.31.0");
        d.version = ">=2,<3".into();
        d.extras = vec!["socks".into()];
        assert_eq!(python_spec(&d), "requests[socks]>=2,<3");
        d.version = String::new();
        d.extras = Vec::new();
        assert_eq!(python_spec(&d), "requests");
    }

    #[test]
    fn js_manifests_keep_scripts_off_and_scope_registries() {
        let mut scoped = dep(DependencyLanguage::Js, "@acme/ui", "^1");
        scoped.registry = Some("https://npm.acme.dev".into());
        let mut custom = dep(DependencyLanguage::Ts, "left-pad", "");
        custom.registry = Some("https://registry.example.com".into());
        let deps = [&scoped, &custom];
        let rc = npmrc(&deps);
        assert!(rc.starts_with("ignore-scripts=true\n"));
        assert!(rc.contains("@acme:registry=https://npm.acme.dev\n"));
        assert!(rc.contains("\nregistry=https://registry.example.com\n"));
        let json: serde_json::Value = serde_json::from_str(&package_json(&deps)).unwrap();
        assert_eq!(json["dependencies"]["@acme/ui"], "^1");
        assert_eq!(json["dependencies"]["left-pad"], "latest");
        assert_eq!(json["private"], true);
    }

    #[test]
    fn go_requirements_default_to_latest() {
        let mut go = dep(DependencyLanguage::Go, "github.com/google/uuid", "v1.6.0");
        assert_eq!(go_requirement(&go), "github.com/google/uuid@v1.6.0");
        go.version = String::new();
        assert_eq!(go_requirement(&go), "github.com/google/uuid@latest");
    }

    #[test]
    fn js_managers_never_run_lifecycle_scripts() {
        for name in ["pnpm", "npm", "bun"] {
            let manager = JsManager::parse(name).unwrap();
            assert!(manager.args().contains(&"--ignore-scripts"), "{name}");
        }
        let deno = JsManager::Deno.args();
        assert_eq!(deno, ["install"]);
        assert!(
            !deno.contains(&"--allow-scripts"),
            "Deno only runs lifecycle scripts with the explicit --allow-scripts opt-in"
        );
        assert_eq!(JsManager::parse("yarn"), None);
    }

    #[tokio::test]
    async fn an_unchanged_manifest_is_not_reinstalled_and_removal_cleans_up() {
        let app = tempfile::tempdir().unwrap();
        let bin = tempfile::tempdir().unwrap();
        let ctx = InstallContext {
            app: app.path(),
            bin: bin.path(),
            notebook: "/w/a.md",
            manager: JsManager::Pnpm,
        };
        let deps = [dep(DependencyLanguage::Rust, "serde", "1")];
        let cancel = Notify::new();
        // Rust has nothing to install.
        assert!(
            install(&ctx, Ecosystem::Rust, &deps, false, &cancel)
                .await
                .is_ok()
        );
        // A fingerprint that matches skips the installer entirely, so a missing `uv` is not an error.
        let py = [dep(DependencyLanguage::Python, "requests", "")];
        let dir = notebook_root(app.path(), "/w/a.md").join("python");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join(FINGERPRINT_FILE),
            fingerprint(&py, Ecosystem::Python, JsManager::Pnpm),
        )
        .unwrap();
        let log = install(&ctx, Ecosystem::Python, &py, false, &cancel)
            .await
            .unwrap();
        assert_eq!(log, ["Already up to date."]);
        // Without the marker a missing environment is reported, and nothing half-installed stays behind.
        std::fs::remove_file(dir.join(FINGERPRINT_FILE)).unwrap();
        let failed = install(&ctx, Ecosystem::Python, &py, false, &cancel)
            .await
            .unwrap_err();
        assert!(failed.0.contains("Auto-Configure"), "{}", failed.0);
        assert!(!dir.exists());
        // No packages left in the manifest: the folder goes away.
        std::fs::create_dir_all(&dir).unwrap();
        install(&ctx, Ecosystem::Python, &[], false, &cancel)
            .await
            .unwrap();
        assert!(!dir.exists());
    }

    #[tokio::test]
    async fn cancelling_stops_the_installer_group() {
        let cancel = std::sync::Arc::new(Notify::new());
        let waker = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(200)).await;
            waker.notify_one();
        });
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", "sleep 30"]);
        let started = std::time::Instant::now();
        let mut log = Vec::new();
        let result = run_logged(cmd, &cancel, &mut log).await;
        assert_eq!(result, Err("cancelled".into()));
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[tokio::test]
    async fn installer_output_lands_in_the_log() {
        let cancel = Notify::new();
        let mut cmd = Command::new("/bin/sh");
        cmd.args(["-c", "echo one; echo two 1>&2"]);
        let mut log = Vec::new();
        run_logged(cmd, &cancel, &mut log).await.unwrap();
        log.sort();
        assert_eq!(log, ["one", "two"]);
        let mut failing = Command::new("/bin/sh");
        failing.args(["-c", "exit 3"]);
        assert!(run_logged(failing, &cancel, &mut log).await.is_err());
    }
}
