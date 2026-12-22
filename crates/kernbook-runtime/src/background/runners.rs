//! The Rust and Python runners: real processes, each in its own process group.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use kernbook_core::{CrateDependency, Dependency, DependencyLanguage, StreamKind};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, watch};
use tokio::time::timeout;

use super::{
    BackgroundRunner, BackgroundTaskState, BoxFuture, ExitWatch, Language, LaunchContext, LogLine,
    RunningProcess, STOP_GRACE, TaskSpec, wait_exit,
};
use crate::toolpath;

/// Output lines longer than this are split, so a process cannot grow one line without bound.
const MAX_LINE_BYTES: u64 = 8 * 1024;
/// How long the exit is held back for the readers to drain what the process wrote last.
const READER_DRAIN: Duration = Duration::from_millis(200);
/// Build output kept for the failure message.
pub(super) const BUILD_TAIL_LINES: usize = 20;

pub fn system_runners() -> Vec<(Language, Arc<dyn BackgroundRunner>)> {
    vec![
        (Language::Rust, Arc::new(RustRunner::default())),
        (Language::Python, Arc::new(PythonRunner)),
        (Language::TypeScript, Arc::new(super::deno::DenoRunner)),
        (Language::JavaScript, Arc::new(super::deno::DenoRunner)),
        (Language::Go, Arc::new(super::go::GoRunner)),
    ]
}

/// A scratch folder removed on drop.
pub(super) struct ScratchDir(pub(super) PathBuf);

impl ScratchDir {
    pub(super) fn create() -> std::io::Result<Self> {
        Self::create_in(&std::env::temp_dir())
    }

    /// A scratch folder inside `base`, for a script that must sit next to the `deno.json` it resolves through.
    pub(super) fn create_in(base: &Path) -> std::io::Result<Self> {
        let dir = base.join(format!("kernbook-bg-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir)?;
        Ok(Self(dir))
    }
}

impl Drop for ScratchDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Sends `signal` to every process of the group led by `pgid`; a group that is already gone is fine.
fn signal_group(pgid: u32, signal: i32) {
    let Ok(pgid) = i32::try_from(pgid) else {
        return;
    };
    // SAFETY: `kill` takes plain integers; a negative pid addresses the process group.
    unsafe {
        libc::kill(-pgid, signal);
    }
}

/// SIGTERM, a grace period for the leader, then SIGKILL for whatever is left of the group.
pub(super) async fn terminate_group(pgid: u32, exit: &mut ExitWatch) {
    signal_group(pgid, libc::SIGTERM);
    let _ = timeout(STOP_GRACE, wait_exit(exit)).await;
    signal_group(pgid, libc::SIGKILL);
    let _ = timeout(STOP_GRACE, wait_exit(exit)).await;
}

async fn read_lines(
    stream: impl AsyncRead + Unpin,
    kind: StreamKind,
    tx: mpsc::UnboundedSender<LogLine>,
) {
    let mut reader = BufReader::new(stream);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match (&mut reader)
            .take(MAX_LINE_BYTES)
            .read_until(b'\n', &mut buf)
            .await
        {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        let text = String::from_utf8_lossy(&buf);
        let line = LogLine {
            stream: kind,
            text: text.trim_end_matches(['\n', '\r']).to_owned(),
        };
        if tx.send(line).is_err() {
            return;
        }
    }
}

/// Spawns `cmd` as the leader of a new process group with its output piped to `lines`.
/// `keep_alive` is dropped once the process has exited.
pub(super) fn spawn_group<T: Send + 'static>(
    mut cmd: Command,
    keep_alive: T,
) -> Result<RunningProcess, String> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .process_group(0);
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("could not start the process: {e}"))?;
    let pid = child
        .id()
        .ok_or("the process ended before it could be tracked")?;
    let (tx, lines) = mpsc::unbounded_channel();
    let mut readers = Vec::new();
    if let Some(out) = child.stdout.take() {
        readers.push(tokio::spawn(read_lines(
            out,
            StreamKind::Stdout,
            tx.clone(),
        )));
    }
    if let Some(err) = child.stderr.take() {
        readers.push(tokio::spawn(read_lines(err, StreamKind::Stderr, tx)));
    }
    let (exit_tx, exit) = watch::channel(None);
    tokio::spawn(async move {
        let status = child.wait().await;
        for reader in readers {
            let _ = timeout(READER_DRAIN, reader).await;
        }
        drop(keep_alive);
        exit_tx.send_replace(Some(status.ok().and_then(|s| s.code())));
    });
    let mut exit_for_stop = exit.clone();
    Ok(RunningProcess {
        pid,
        lines,
        exit,
        terminate: Box::new(move || {
            Box::pin(async move { terminate_group(pid, &mut exit_for_stop).await })
        }),
    })
}

pub struct PythonRunner;

impl BackgroundRunner for PythonRunner {
    fn launch(
        &self,
        spec: TaskSpec,
        ctx: LaunchContext,
    ) -> BoxFuture<Result<RunningProcess, String>> {
        Box::pin(async move {
            let python = spec.workspace.join(".venv/bin/python");
            if !python.is_file() {
                return Err(
                    "the workspace has no .venv/bin/python; run Auto-Configure first".into(),
                );
            }
            (ctx.report)(BackgroundTaskState::Starting);
            let scratch = ScratchDir::create().map_err(|e| e.to_string())?;
            let script = scratch.0.join("main.py");
            std::fs::write(&script, &spec.code).map_err(|e| e.to_string())?;
            let mut cmd = Command::new(python);
            cmd.arg("-u")
                .arg(&script)
                .current_dir(&spec.workspace)
                .envs(spec.envs)
                .envs(spec.package_env);
            spawn_group(cmd, scratch)
        })
    }
}

/// `cargo` is looked up on the augmented PATH unless a path is given.
#[derive(Default)]
pub struct RustRunner {
    pub cargo: Option<PathBuf>,
}

/// `name = spec` lines of the micro-crate's `[dependencies]`: the `:dep` directives of the cell, then the
/// notebook's crates that the cell does not already name. Also returns the code without its directives.
#[cfg(test)]
fn split_dependencies(
    code: &str,
    crates: &[CrateDependency],
) -> Result<(Vec<String>, String), String> {
    split_unified_dependencies(code, crates, &[])
}

/// Like [`split_dependencies`], then the notebook's unified Rust dependencies that no `:dep` directive
/// or legacy crate already names; they keep their `defaultFeatures` setting.
fn split_unified_dependencies(
    code: &str,
    crates: &[CrateDependency],
    dependencies: &[Dependency],
) -> Result<(Vec<String>, String), String> {
    let (mut deps, mut names, mut body) = (Vec::new(), Vec::<String>::new(), Vec::new());
    for line in code.lines() {
        let Some(dep) = line.trim_start().strip_prefix(":dep ") else {
            body.push(line);
            continue;
        };
        let dep = dep.trim();
        let name = dep.split('=').next().unwrap_or_default().trim();
        let valid_name = !name.is_empty()
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
        if !valid_name || !dep.contains('=') {
            return Err(format!("invalid :dep directive: {dep}"));
        }
        names.push(name.to_owned());
        deps.push(dep.to_owned());
    }
    for krate in crates {
        if names.contains(&krate.name) {
            continue;
        }
        krate.validate()?;
        let features: Vec<String> = krate.features.iter().map(|f| format!("\"{f}\"")).collect();
        deps.push(format!(
            "{} = {{ version = \"{}\", features = [{}] }}",
            krate.name,
            krate.version,
            features.join(", ")
        ));
        names.push(krate.name.clone());
    }
    for dep in dependencies
        .iter()
        .filter(|d| d.language == DependencyLanguage::Rust)
    {
        let name = dep.effective_name();
        if names.iter().any(|n| n == name) {
            continue;
        }
        deps.push(dep.cargo_manifest_line()?);
        names.push(name.to_owned());
    }
    Ok((deps, body.join("\n")))
}

/// shortcut: a cell without `fn main` is wrapped whole, so `use` and items are fine but `#![...]` is not;
/// upgrade when cells need crate attributes.
fn main_source(body: &str) -> String {
    if body.contains("fn main") {
        body.to_owned()
    } else {
        format!("fn main() {{\n{body}\n}}\n")
    }
}

/// One target folder for every task, so dependencies compile once.
fn target_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("CARGO_TARGET_DIR") {
        return PathBuf::from(dir);
    }
    match std::env::var_os("HOME") {
        Some(home) => Path::new(&home).join(".cache/kernbook/background-target"),
        None => std::env::temp_dir().join("kernbook-background-target"),
    }
}

/// The path of the binary named by a `compiler-artifact` line of `cargo build --message-format=json`.
fn built_executable(json_line: &str, package: &str) -> Option<PathBuf> {
    let message: serde_json::Value = serde_json::from_str(json_line).ok()?;
    if message["reason"] != "compiler-artifact" || message["target"]["name"] != package {
        return None;
    }
    message["executable"].as_str().map(PathBuf::from)
}

impl RustRunner {
    /// Builds the micro-crate (never `cargo run`) and returns its binary.
    async fn build(
        &self,
        spec: &TaskSpec,
        ctx: &LaunchContext,
        scratch: &ScratchDir,
        package: &str,
    ) -> Result<PathBuf, String> {
        let (deps, body) =
            split_unified_dependencies(&spec.code, &spec.crates, &spec.dependencies)?;
        let manifest = format!(
            "[package]\nname = \"{package}\"\nversion = \"0.0.0\"\nedition = \"2021\"\n\n[workspace]\n\n[dependencies]\n{}\n",
            deps.join("\n")
        );
        std::fs::create_dir_all(scratch.0.join("src")).map_err(|e| e.to_string())?;
        std::fs::write(scratch.0.join("Cargo.toml"), manifest).map_err(|e| e.to_string())?;
        std::fs::write(scratch.0.join("src/main.rs"), main_source(&body))
            .map_err(|e| e.to_string())?;

        let mut cmd = match &self.cargo {
            Some(cargo) => Command::new(cargo),
            None => toolpath::command("cargo"),
        };
        cmd.args(["build", "--message-format=json"])
            .current_dir(&scratch.0)
            .env("CARGO_TARGET_DIR", target_dir())
            .env("CARGO_PROFILE_DEV_DEBUG", "false")
            .env("CARGO_PROFILE_DEV_INCREMENTAL", "true");
        let mut build = spawn_group(cmd, ())?;
        let (mut executable, mut tail) = (None, std::collections::VecDeque::new());
        let mut note = |line: LogLine| {
            if line.stream == StreamKind::Stdout {
                executable = built_executable(&line.text, package).or(executable.take());
            } else {
                if tail.len() == BUILD_TAIL_LINES {
                    tail.pop_front();
                }
                tail.push_back(line.text);
            }
        };
        let terminate = build.terminate;
        let code = loop {
            tokio::select! {
                biased;
                () = ctx.cancel.notified() => {
                    terminate().await;
                    return Err("build cancelled".into());
                }
                Some(line) = build.lines.recv() => note(line),
                code = wait_exit(&mut build.exit) => break code,
            }
        };
        while let Ok(line) = build.lines.try_recv() {
            note(line);
        }
        if code != Some(0) {
            let tail: Vec<String> = tail.into_iter().collect();
            return Err(format!("cargo build failed:\n{}", tail.join("\n")));
        }
        executable.ok_or_else(|| "cargo build produced no binary".into())
    }
}

impl BackgroundRunner for RustRunner {
    fn builds(&self) -> bool {
        true
    }

    fn launch(
        &self,
        spec: TaskSpec,
        ctx: LaunchContext,
    ) -> BoxFuture<Result<RunningProcess, String>> {
        let runner = Self {
            cargo: self.cargo.clone(),
        };
        Box::pin(async move {
            let package = format!("kbg_{}", uuid::Uuid::new_v4().simple());
            let scratch = ScratchDir::create().map_err(|e| e.to_string())?;
            (ctx.report)(BackgroundTaskState::Building);
            let binary = runner.build(&spec, &ctx, &scratch, &package).await?;
            drop(scratch);
            (ctx.report)(BackgroundTaskState::Starting);
            let mut cmd = Command::new(binary);
            cmd.current_dir(&spec.workspace)
                .envs(spec.envs)
                .envs(spec.package_env);
            spawn_group(cmd, ())
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn dep_directives_become_manifest_lines() {
        let crates = vec![
            CrateDependency {
                name: "serde".into(),
                version: "1".into(),
                features: vec!["derive".into()],
            },
            CrateDependency {
                name: "rand".into(),
                version: "0.8".into(),
                features: vec![],
            },
        ];
        let code = ":dep rand = \"0.9\"\nfn main() {}";
        let (deps, body) = split_dependencies(code, &crates).unwrap();
        assert_eq!(body, "fn main() {}");
        assert_eq!(deps[0], "rand = \"0.9\"");
        assert_eq!(
            deps[1],
            "serde = { version = \"1\", features = [\"derive\"] }"
        );
        assert_eq!(deps.len(), 2);
        assert!(split_dependencies(":dep nope", &[]).is_err());
        assert!(split_dependencies(":dep [x] = 1", &[]).is_err());
    }

    #[test]
    fn code_without_main_is_wrapped() {
        assert!(main_source("println!(1);").starts_with("fn main()"));
        assert_eq!(main_source("fn main() {}"), "fn main() {}");
    }

    #[test]
    fn executable_comes_from_the_matching_artifact() {
        let line =
            r#"{"reason":"compiler-artifact","target":{"name":"kbg_x"},"executable":"/t/kbg_x"}"#;
        assert_eq!(
            built_executable(line, "kbg_x"),
            Some(PathBuf::from("/t/kbg_x"))
        );
        assert_eq!(built_executable(line, "other"), None);
        assert_eq!(built_executable("not json", "kbg_x"), None);
    }

    fn alive(pid: i32) -> bool {
        // SAFETY: signal 0 only checks that the process exists.
        unsafe { libc::kill(pid, 0) == 0 }
    }

    async fn gone(pid: i32) -> bool {
        for _ in 0..100 {
            if !alive(pid) {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        false
    }

    /// Starts `script` under `sh`, which backgrounds a `sleep` and prints its pid first.
    async fn spawn_sleeper(script: &str) -> (RunningProcess, i32) {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", script]);
        let mut process = spawn_group(cmd, ()).unwrap();
        let line = timeout(Duration::from_secs(5), process.lines.recv())
            .await
            .unwrap()
            .unwrap();
        let sleeper = line.text.trim().parse().unwrap();
        assert!(alive(sleeper));
        (process, sleeper)
    }

    #[tokio::test]
    async fn stop_ends_the_whole_process_group() {
        let (process, sleeper) = spawn_sleeper("sleep 300 & echo $!; wait").await;
        (process.terminate)().await;
        assert!(gone(sleeper).await, "the child of the shell survived");
    }

    #[tokio::test]
    async fn stop_kills_a_group_that_ignores_sigterm() {
        let (process, sleeper) = spawn_sleeper("trap '' TERM; sleep 300 & echo $!; wait").await;
        let started = std::time::Instant::now();
        (process.terminate)().await;
        assert!(started.elapsed() >= STOP_GRACE);
        assert!(gone(sleeper).await, "SIGKILL did not reach the child");
    }

    #[tokio::test]
    async fn cancelling_the_build_ends_its_process_group() {
        let dir = tempfile::tempdir().unwrap();
        let pidfile = dir.path().join("pid");
        let cargo = dir.path().join("cargo");
        std::fs::write(
            &cargo,
            format!(
                "#!/bin/sh\nsleep 300 &\necho $! > {}\nwait\n",
                pidfile.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&cargo, std::os::unix::fs::PermissionsExt::from_mode(0o755))
            .unwrap();
        let runner = RustRunner { cargo: Some(cargo) };
        let cancel = Arc::new(tokio::sync::Notify::new());
        let ctx = LaunchContext {
            report: Arc::new(|_| {}),
            cancel: cancel.clone(),
        };
        let spec = TaskSpec {
            language: Language::Rust,
            code: "fn main() {}".into(),
            crates: Vec::new(),
            dependencies: Vec::new(),
            workspace: dir.path().to_path_buf(),
            envs: Vec::new(),
            package_env: Vec::new(),
        };
        let launch = tokio::spawn(runner.launch(spec, ctx));
        let sleeper = loop {
            if let Ok(text) = std::fs::read_to_string(&pidfile)
                && let Ok(pid) = text.trim().parse::<i32>()
            {
                break pid;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        cancel.notify_one();
        let result = timeout(Duration::from_secs(10), launch)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(result.err().as_deref(), Some("build cancelled"));
        assert!(
            gone(sleeper).await,
            "the build's child survived the cancellation"
        );
    }

    #[tokio::test]
    async fn rust_cell_builds_runs_reports_its_port_and_stops() {
        use super::super::{BackgroundTaskActor, BackgroundTaskEvent, TaskKey};
        let workspace = tempfile::tempdir().unwrap();
        let actor = BackgroundTaskActor::system(Arc::new(crate::clock::SystemClock), true);
        let events = Arc::new(std::sync::Mutex::new(Vec::new()));
        let store = events.clone();
        let key = TaskKey {
            notebook_path: "n.md".into(),
            cell_id: "c".into(),
        };
        let spec = TaskSpec {
            language: Language::Rust,
            code: "fn main() { println!(\"listening on 127.0.0.1:4321\"); \
                   loop { std::thread::sleep(std::time::Duration::from_secs(1)); } }"
                .into(),
            crates: Vec::new(),
            dependencies: Vec::new(),
            workspace: workspace.path().to_path_buf(),
            envs: vec![("KERNBOOK_TEST".into(), "1".into())],
            package_env: Vec::new(),
        };
        actor
            .start(
                key.clone(),
                spec,
                Arc::new(move |e| store.lock().unwrap().push(e)),
            )
            .unwrap();
        let pid = timeout(Duration::from_secs(120), async {
            loop {
                let seen = events.lock().unwrap().clone();
                if let Some(BackgroundTaskEvent::StateChanged {
                    state: BackgroundTaskState::Failed { message },
                }) = seen.iter().find(|e| {
                    matches!(
                        e,
                        BackgroundTaskEvent::StateChanged {
                            state: BackgroundTaskState::Failed { .. }
                        }
                    )
                }) {
                    panic!("task failed: {message}");
                }
                if seen.contains(&BackgroundTaskEvent::PortDetected { port: 4321 })
                    && let Some(info) = actor.list().first()
                    && let BackgroundTaskState::Running { pid, .. } = info.state
                {
                    return pid;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        })
        .await
        .unwrap();
        actor.stop(&key).await;
        assert!(gone(i32::try_from(pid).unwrap()).await);
        assert!(actor.list().is_empty());
    }
}
