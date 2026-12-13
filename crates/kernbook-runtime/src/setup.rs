//! Auto-Configure: the fixed steps that set a language's runtime up, in user scope.
//! Only the ids in [`STEPS`] can run. Their programs, arguments and URLs live in this file, nothing
//! comes from the webview, no shell is started, and nothing needs administrator rights or touches
//! the user's shell profile.

use std::future::Future;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::Notify;

use crate::download::{Transfer, fetch_verified};
use crate::toolpath::{command, find_tool, is_executable, succeeds};
use crate::{Error, Result};

/// Every runnable step with the language it sets up, in the order they must run: a step may rely on the
/// ones before it (`evcxr-register` needs `evcxr-install`, which needs a Rust toolchain and a linker).
const STEPS: [(&str, &str); 8] = [
    ("xcode-clt", "rust"),
    ("rustup-install", "rust"),
    ("rust-src", "rust"),
    ("evcxr-install", "rust"),
    ("evcxr-register", "rust"),
    ("uv-install", "python"),
    ("python-env", "python"),
    ("python-register", "python"),
];

/// Official `rustup-init`, pinned: `https://static.rust-lang.org/rustup/archive/<version>/<triple>/rustup-init.sha256`.
const RUSTUP_VERSION: &str = "1.29.3";
const RUSTUP_INIT_SHA256: [(&str, &str); 2] = [
    (
        "aarch64",
        "63752a1919a3a4793173ec70f8f212621a7ce38ba6a246095984482f4de20f9f",
    ),
    (
        "x86_64",
        "bc107f1fb0228de7fa32413c89c1b305cea9cd256e94b01150cd054128145429",
    ),
];

/// `uv`, pinned: the `.sha256` files of `https://github.com/astral-sh/uv/releases/tag/<version>`.
const UV_VERSION: &str = "0.13.15";
const UV_SHA256: [(&str, &str); 2] = [
    (
        "aarch64",
        "fd5de59c5e2bb987ee79ecfc4176973a0ad0befa8a8833e2dbf09a17678a6c21",
    ),
    (
        "x86_64",
        "75e3ab5a3697d6dcc63c1a164d22e1737b7f3d14f81ee0a139eae6727f95def5",
    ),
];

/// The Python the app's own environment is built on.
const PYTHON_VERSION: &str = "3.13";

const CLT_POLL: Duration = Duration::from_secs(2);
const CLT_TIMEOUT: Duration = Duration::from_secs(30 * 60);

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SetupEvent {
    StepStarted {
        step: String,
    },
    Output {
        step: String,
        stream: &'static str,
        text: String,
    },
    /// Bytes of a verified download; only sent while the total size is known.
    Progress {
        step: String,
        current_bytes: u64,
        total_bytes: u64,
    },
    StepFinished {
        step: String,
        ok: bool,
    },
    /// Last event of a run; `ok` is false when a step failed or the run was cancelled.
    Done {
        ok: bool,
        cancelled: bool,
    },
}

enum Outcome {
    Succeeded,
    Failed,
    Cancelled,
}

/// What a step is working with: the app's data folder, the cancel signal and where its output goes.
struct Ctx<'a> {
    app: &'a Path,
    step: &'a str,
    cancel: &'a Notify,
    emit: &'a mut (dyn FnMut(SetupEvent) + Send),
}

impl Ctx<'_> {
    fn line(&mut self, stream: &'static str, text: String) {
        (self.emit)(SetupEvent::Output {
            step: self.step.into(),
            stream,
            text,
        });
    }

    fn say(&mut self, text: impl Into<String>) {
        self.line("stdout", text.into());
    }

    fn fail(&mut self, text: impl Into<String>) -> Outcome {
        self.line("stderr", text.into());
        Outcome::Failed
    }
}

/// The requested step ids in run order, or an error naming the first unknown one.
pub fn plan(requested: &[String]) -> Result<Vec<&'static str>> {
    if let Some(unknown) = requested
        .iter()
        .find(|r| !STEPS.iter().any(|(id, _)| id == r))
    {
        return Err(Error::Kernel(format!("unknown setup step: {unknown}")));
    }
    Ok(STEPS
        .iter()
        .filter(|(id, _)| requested.iter().any(|r| r == id))
        .map(|(id, _)| *id)
        .collect())
}

/// Runs the requested steps in order, stopping at the first failure, and reports through `emit`.
/// `app_dir` is the app's data folder, where tools, the Python environment and kernelspecs go.
/// Notifying `cancel` stops the running step and ends the run.
pub async fn run_steps(
    requested: &[String],
    app_dir: &Path,
    cancel: &Notify,
    mut emit: impl FnMut(SetupEvent) + Send,
) -> Result<()> {
    let mut ok = true;
    let mut cancelled = false;
    for id in plan(requested)? {
        emit(SetupEvent::StepStarted { step: id.into() });
        let mut ctx = Ctx {
            app: app_dir,
            step: id,
            cancel,
            emit: &mut emit,
        };
        let outcome = run_step(id, &mut ctx).await;
        emit(SetupEvent::StepFinished {
            step: id.into(),
            ok: matches!(outcome, Outcome::Succeeded),
        });
        match outcome {
            Outcome::Succeeded => {}
            Outcome::Failed => ok = false,
            Outcome::Cancelled => {
                ok = false;
                cancelled = true;
            }
        }
        if !ok {
            break;
        }
    }
    emit(SetupEvent::Done { ok, cancelled });
    Ok(())
}

async fn run_step(id: &str, ctx: &mut Ctx<'_>) -> Outcome {
    match id {
        "xcode-clt" => command_line_tools(ctx).await,
        "rustup-install" => rustup_install(ctx).await,
        "rust-src" => run_tool(ctx, "rustup", &["component", "add", "rust-src"]).await,
        "evcxr-install" => run_tool(ctx, "cargo", &["install", "--locked", "evcxr_jupyter"]).await,
        "evcxr-register" => evcxr_register(ctx),
        "uv-install" => uv_install(ctx).await,
        "python-env" => python_env(ctx).await,
        "python-register" => python_register(ctx),
        other => ctx.fail(format!("unknown setup step: {other}")),
    }
}

fn tools_dir(app: &Path) -> PathBuf {
    app.join("tools")
}

fn uv_bin(app: &Path) -> PathBuf {
    tools_dir(app).join("uv")
}

fn venv_dir(app: &Path) -> PathBuf {
    app.join("python/venv")
}

/// The value of `table` for this build's CPU architecture.
fn for_this_arch(table: &[(&'static str, &'static str)]) -> Option<&'static str> {
    table
        .iter()
        .find(|(arch, _)| *arch == std::env::consts::ARCH)
        .map(|(_, value)| *value)
}

// --- Apple Command Line Tools ---------------------------------------------------------------

/// The linker is ready when `xcode-select` knows the tools and `xcrun` can find `cc`. `xcrun` is only asked
/// after `xcode-select -p` succeeds: without the tools, running it makes macOS offer the installer again.
async fn clt_ready() -> bool {
    succeeds("xcode-select", &["-p"]).await && succeeds("xcrun", &["--find", "cc"]).await
}

async fn command_line_tools(ctx: &mut Ctx<'_>) -> Outcome {
    if clt_ready().await {
        ctx.say("The Command Line Tools are already installed.");
        return Outcome::Succeeded;
    }
    ctx.say("Opening Apple's installer. Follow its prompts: kernbook continues when it finishes.");
    match run_tool(ctx, "xcode-select", &["--install"]).await {
        Outcome::Succeeded => {}
        other => return other,
    }
    ctx.say("Waiting for the installation to finish…");
    match wait_until(clt_ready, CLT_POLL, CLT_TIMEOUT, ctx.cancel).await {
        Wait::Ready => {
            ctx.say("The Command Line Tools are installed.");
            Outcome::Succeeded
        }
        Wait::Cancelled => Outcome::Cancelled,
        Wait::TimedOut => ctx.fail("Timed out waiting for the Command Line Tools installer."),
    }
}

#[derive(Debug, PartialEq)]
enum Wait {
    Ready,
    Cancelled,
    TimedOut,
}

/// Polls `ready` every `every` until it is true, `limit` has passed or `cancel` fires.
async fn wait_until<F, Fut>(mut ready: F, every: Duration, limit: Duration, cancel: &Notify) -> Wait
where
    F: FnMut() -> Fut,
    Fut: Future<Output = bool>,
{
    let deadline = Instant::now() + limit;
    loop {
        if ready().await {
            return Wait::Ready;
        }
        if Instant::now() >= deadline {
            return Wait::TimedOut;
        }
        tokio::select! {
            () = tokio::time::sleep(every) => {}
            () = cancel.notified() => return Wait::Cancelled,
        }
    }
}

// --- Rust -------------------------------------------------------------------------------------

/// Downloads the pinned `rustup-init`, checks its SHA-256 and runs it for the current user only
/// (`~/.rustup`, `~/.cargo`), without touching the shell profile.
async fn rustup_install(ctx: &mut Ctx<'_>) -> Outcome {
    let Some(sha256) = for_this_arch(&RUSTUP_INIT_SHA256) else {
        return ctx.fail("This Mac's processor is not supported by the Rust installer.");
    };
    let dest = ctx.app.join("tmp/rustup-init");
    let mut outcome = download(ctx, &rustup_url(std::env::consts::ARCH), sha256, &dest).await;
    if matches!(outcome, Outcome::Succeeded) {
        outcome = match std::fs::set_permissions(&dest, std::fs::Permissions::from_mode(0o755)) {
            Ok(()) => {
                ctx.say("Running rustup-init for the current user.");
                let mut init = command(&dest);
                init.args([
                    "-y",
                    "--default-toolchain",
                    "stable",
                    "--profile",
                    "minimal",
                    "--component",
                    "rust-src",
                    "--no-modify-path",
                ]);
                run_command(init, ctx).await
            }
            Err(e) => ctx.fail(e.to_string()),
        };
    }
    std::fs::remove_file(&dest).unwrap_or_default();
    outcome
}

fn rustup_url(arch: &str) -> String {
    format!(
        "https://static.rust-lang.org/rustup/archive/{RUSTUP_VERSION}/{arch}-apple-darwin/rustup-init"
    )
}

/// Registers the Rust kernel in the app's kernels folder, pointing at the `evcxr_jupyter` binary found
/// on the tool path. `~/Library/Jupyter/kernels` is left alone.
fn evcxr_register(ctx: &mut Ctx<'_>) -> Outcome {
    let Some(binary) = find_tool("evcxr_jupyter") else {
        return ctx.fail("evcxr_jupyter not found");
    };
    register_kernelspec(ctx, "rust", &rust_kernelspec(&binary))
}

/// The kernelspec `evcxr_jupyter --install` writes, for the binary at `binary`.
fn rust_kernelspec(binary: &Path) -> Value {
    json!({
        "argv": [binary.to_string_lossy(), "--control_file", "{connection_file}"],
        "display_name": "Rust",
        "interrupt_mode": "message",
        "language": "rust",
    })
}

// --- Python -----------------------------------------------------------------------------------

/// Downloads the pinned `uv` into the app's tools folder, checks its SHA-256 and unpacks it.
async fn uv_install(ctx: &mut Ctx<'_>) -> Outcome {
    let uv = uv_bin(ctx.app);
    if is_executable(&uv) {
        ctx.say(format!("uv is already installed: {}", uv.display()));
        return Outcome::Succeeded;
    }
    let Some(sha256) = for_this_arch(&UV_SHA256) else {
        return ctx.fail("This Mac's processor is not supported by the Python installer.");
    };
    let arch = std::env::consts::ARCH;
    let archive = ctx.app.join("tmp/uv.tar.gz");
    let mut outcome = download(ctx, &uv_url(arch), sha256, &archive).await;
    if matches!(outcome, Outcome::Succeeded) {
        outcome = unpack_uv(ctx, &archive, arch).await;
    }
    std::fs::remove_file(&archive).unwrap_or_default();
    outcome
}

fn uv_url(arch: &str) -> String {
    format!(
        "https://github.com/astral-sh/uv/releases/download/{UV_VERSION}/uv-{arch}-apple-darwin.tar.gz"
    )
}

/// Extracts the `uv` binary of the release archive into the app's tools folder.
async fn unpack_uv(ctx: &mut Ctx<'_>, archive: &Path, arch: &str) -> Outcome {
    let tools = tools_dir(ctx.app);
    if let Err(e) = std::fs::create_dir_all(&tools) {
        return ctx.fail(e.to_string());
    }
    let Some(tar) = find_tool("tar") else {
        return ctx.fail("tar not found");
    };
    let mut extract = command(tar);
    extract
        .arg("-xzf")
        .arg(archive)
        .arg("-C")
        .arg(&tools)
        .args(["--strip-components", "1"])
        .arg(format!("uv-{arch}-apple-darwin/uv"));
    match run_command(extract, ctx).await {
        Outcome::Succeeded if is_executable(&uv_bin(ctx.app)) => {
            ctx.say(format!("uv {UV_VERSION} installed in {}", tools.display()));
            Outcome::Succeeded
        }
        Outcome::Succeeded => ctx.fail("The uv archive did not contain the uv binary."),
        other => other,
    }
}

/// A `uv` command that keeps everything it installs or caches inside the app's data folder and never
/// looks at the Pythons of the system.
fn uv_command(app: &Path) -> Command {
    let python = app.join("python");
    let mut uv = command(uv_bin(app));
    uv.env("UV_PYTHON_INSTALL_DIR", python.join("interpreters"))
        .env("UV_PYTHON_INSTALL_BIN", "0")
        .env("UV_PYTHON_PREFERENCE", "only-managed")
        .env("UV_CACHE_DIR", python.join("cache"))
        .env("UV_NO_CONFIG", "1");
    uv
}

/// Creates the app's virtual environment on a Python that `uv` downloads, then installs `ipykernel` in it.
async fn python_env(ctx: &mut Ctx<'_>) -> Outcome {
    if !is_executable(&uv_bin(ctx.app)) {
        return ctx.fail("uv is not installed");
    }
    let venv = venv_dir(ctx.app);
    ctx.say(format!(
        "Creating the Python environment in {}",
        venv.display()
    ));
    let mut create = uv_command(ctx.app);
    create
        .args(["venv", "--python", PYTHON_VERSION, "--allow-existing"])
        .arg(&venv);
    match run_command(create, ctx).await {
        Outcome::Succeeded => {}
        other => return other,
    }
    ctx.say("Installing ipykernel");
    let mut install = uv_command(ctx.app);
    install
        .args(["pip", "install", "--python"])
        .arg(venv.join("bin/python"))
        .arg("ipykernel");
    run_command(install, ctx).await
}

/// Registers the environment's Python as the `python3` kernel in the app's kernels folder.
fn python_register(ctx: &mut Ctx<'_>) -> Outcome {
    let python = venv_dir(ctx.app).join("bin/python");
    if !is_executable(&python) {
        return ctx.fail("The Python environment is not set up yet");
    }
    register_kernelspec(ctx, "python3", &python_kernelspec(&python))
}

fn python_kernelspec(python: &Path) -> Value {
    json!({
        "argv": [python.to_string_lossy(), "-m", "ipykernel_launcher", "-f", "{connection_file}"],
        "display_name": "Python 3",
        "language": "python",
    })
}

// --- Shared ----------------------------------------------------------------------------------

/// Writes `<app>/kernels/<name>/kernel.json` atomically.
fn register_kernelspec(ctx: &mut Ctx<'_>, name: &str, spec: &Value) -> Outcome {
    let dir = ctx.app.join("kernels").join(name);
    let written = std::fs::create_dir_all(&dir).and_then(|()| {
        let tmp = dir.join("kernel.json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(spec)?)?;
        std::fs::rename(&tmp, dir.join("kernel.json"))
    });
    match written {
        Ok(()) => {
            ctx.say(format!("Registered the {name} kernel in {}", dir.display()));
            Outcome::Succeeded
        }
        Err(e) => ctx.fail(format!("could not register the {name} kernel: {e}")),
    }
}

/// Downloads `url` to `dest` with its checksum verified, reporting each line of progress.
async fn download(ctx: &mut Ctx<'_>, url: &str, sha256: &str, dest: &Path) -> Outcome {
    if let Some(dir) = dest.parent()
        && let Err(e) = std::fs::create_dir_all(dir)
    {
        return ctx.fail(e.to_string());
    }
    let cancel = ctx.cancel;
    let (step, emit) = (ctx.step.to_owned(), &mut *ctx.emit);
    let result = fetch_verified(url, sha256, dest, cancel, |transfer| {
        emit(match transfer {
            Transfer::Line(text) => SetupEvent::Output {
                step: step.clone(),
                stream: "stdout",
                text,
            },
            Transfer::Progress { received, total } => SetupEvent::Progress {
                step: step.clone(),
                current_bytes: received,
                total_bytes: total,
            },
        });
    })
    .await;
    match result {
        Ok(true) => Outcome::Succeeded,
        Ok(false) => Outcome::Cancelled,
        Err(e) => ctx.fail(e.to_string()),
    }
}

/// Runs the tool `program` found on the tool path, or fails when there is none.
async fn run_tool(ctx: &mut Ctx<'_>, program: &str, args: &[&str]) -> Outcome {
    match find_tool(program) {
        Some(path) => {
            let mut tool = command(path);
            tool.args(args);
            run_command(tool, ctx).await
        }
        None => ctx.fail(format!("{program} not found")),
    }
}

/// Runs `command` without a shell, streaming its output line by line; cancelling kills it.
async fn run_command(mut command: Command, ctx: &mut Ctx<'_>) -> Outcome {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(e) => return ctx.fail(e.to_string()),
    };
    let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) else {
        return Outcome::Failed;
    };
    let mut stdout = BufReader::new(stdout).lines();
    let mut stderr = BufReader::new(stderr).lines();
    let (mut stdout_open, mut stderr_open) = (true, true);
    while stdout_open || stderr_open {
        let (stream, line) = tokio::select! {
            l = stdout.next_line(), if stdout_open => ("stdout", l),
            l = stderr.next_line(), if stderr_open => ("stderr", l),
            () = ctx.cancel.notified() => {
                child.kill().await.unwrap_or_default();
                return Outcome::Cancelled;
            }
        };
        match line {
            Ok(Some(text)) => ctx.line(stream, text),
            _ if stream == "stdout" => stdout_open = false,
            _ => stderr_open = false,
        }
    }
    match child.wait().await {
        Ok(status) if status.success() => Outcome::Succeeded,
        Ok(status) => ctx.fail(format!("exited with {status}")),
        Err(e) => ctx.fail(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    type TestResult = std::result::Result<(), Box<dyn std::error::Error>>;

    fn ask(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|s| s.to_string()).collect()
    }

    /// Runs `ids` against a temporary app folder and returns the events.
    async fn run(ids: &[&str], app: &Path) -> std::result::Result<Vec<SetupEvent>, Error> {
        let mut events = Vec::new();
        run_steps(&ask(ids), app, &Notify::new(), |e| events.push(e)).await?;
        Ok(events)
    }

    fn output(events: &[SetupEvent]) -> String {
        events
            .iter()
            .filter_map(|e| match e {
                SetupEvent::Output { text, .. } => Some(text.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    fn fake_executable(path: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(path.parent().unwrap_or(Path::new("/")))?;
        std::fs::write(path, "#!/bin/sh\n")?;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755))
    }

    /// A download step reports byte progress as its own event, next to the log lines.
    #[tokio::test]
    async fn a_download_step_reports_progress_events() -> TestResult {
        use std::io::{Read, Write};
        let body = b"kernbook".to_vec();
        let listener = std::net::TcpListener::bind("127.0.0.1:0")?;
        let url = format!("http://127.0.0.1:{}/f", listener.local_addr()?.port());
        let served = body.clone();
        std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                stream.read(&mut [0; 512]).unwrap_or_default();
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n",
                    served.len()
                );
                stream.write_all(head.as_bytes()).unwrap_or_default();
                stream.write_all(&served).unwrap_or_default();
            }
        });
        let dir = tempfile::tempdir()?;
        let sha = format!("{:x}", <sha2::Sha256 as sha2::Digest>::digest(&body));
        let mut events = Vec::new();
        let cancel = Notify::new();
        let mut emit = |e| events.push(e);
        let mut ctx = Ctx {
            app: dir.path(),
            step: "uv-install",
            cancel: &cancel,
            emit: &mut emit,
        };
        let outcome = download(&mut ctx, &url, &sha, &dir.path().join("f")).await;
        assert!(matches!(outcome, Outcome::Succeeded));
        assert!(events.iter().any(|e| matches!(
            e,
            SetupEvent::Progress { step, current_bytes: 8, total_bytes: 8 } if step == "uv-install"
        )));
        Ok(())
    }

    #[test]
    fn plan_orders_dedupes_and_rejects_unknown_steps() {
        let planned = plan(&ask(&[
            "python-register",
            "evcxr-register",
            "rust-src",
            "uv-install",
            "evcxr-install",
            "rustup-install",
            "rust-src",
            "xcode-clt",
            "python-env",
        ]));
        assert_eq!(
            planned.ok(),
            Some(vec![
                "xcode-clt",
                "rustup-install",
                "rust-src",
                "evcxr-install",
                "evcxr-register",
                "uv-install",
                "python-env",
                "python-register",
            ])
        );
        assert!(plan(&ask(&["rust-src", "rm -rf /"])).is_err());
        assert!(plan(&ask(&["sh -c true"])).is_err());
    }

    #[test]
    fn a_step_of_each_language_is_listed_once() {
        let mut ids: Vec<_> = STEPS.iter().map(|(id, _)| *id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), STEPS.len());
        assert!(STEPS.iter().any(|(_, language)| *language == "python"));
        assert!(STEPS.iter().any(|(_, language)| *language == "rust"));
    }

    #[test]
    fn pinned_checksums_cover_both_mac_architectures() {
        for table in [&RUSTUP_INIT_SHA256, &UV_SHA256] {
            let archs: Vec<_> = table.iter().map(|(arch, _)| *arch).collect();
            assert_eq!(archs, ["aarch64", "x86_64"]);
            assert!(
                table
                    .iter()
                    .all(|(_, sha)| sha.len() == 64 && sha.chars().all(|c| c.is_ascii_hexdigit()))
            );
        }
    }

    #[tokio::test]
    async fn streams_output_and_reports_exit_status() {
        let cancel = Notify::new();
        let mut lines = Vec::new();
        let mut emit = |e| {
            if let SetupEvent::Output { stream, text, .. } = e {
                lines.push(format!("{stream}:{text}"));
            }
        };
        let mut ctx = Ctx {
            app: Path::new("/"),
            step: "t",
            cancel: &cancel,
            emit: &mut emit,
        };
        let mut sh = Command::new("/bin/sh");
        sh.args(["-c", "echo out; echo err >&2; exit 3"]);
        let outcome = run_command(sh, &mut ctx).await;
        lines.sort();
        assert!(matches!(outcome, Outcome::Failed));
        assert_eq!(
            lines,
            [
                "stderr:err",
                "stderr:exited with exit status: 3",
                "stdout:out"
            ]
        );
    }

    #[tokio::test]
    async fn cancel_kills_the_running_command() {
        let cancel = Arc::new(Notify::new());
        let trigger = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(100)).await;
            trigger.notify_one();
        });
        let started = Instant::now();
        let mut emit = |_| {};
        let mut ctx = Ctx {
            app: Path::new("/"),
            step: "t",
            cancel: &cancel,
            emit: &mut emit,
        };
        let mut sleep = Command::new("/bin/sleep");
        sleep.arg("30");
        let outcome = run_command(sleep, &mut ctx).await;
        assert!(matches!(outcome, Outcome::Cancelled));
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    #[tokio::test]
    async fn waiting_ends_when_ready_times_out_or_is_cancelled() {
        let polls = AtomicUsize::new(0);
        let ready_third_time = || {
            let n = polls.fetch_add(1, Ordering::Relaxed);
            async move { n >= 2 }
        };
        let short = Duration::from_millis(5);
        let waited = wait_until(
            ready_third_time,
            short,
            Duration::from_secs(5),
            &Notify::new(),
        )
        .await;
        assert_eq!(waited, Wait::Ready);
        assert_eq!(polls.load(Ordering::Relaxed), 3);

        let never = || async { false };
        assert_eq!(
            wait_until(never, short, Duration::from_millis(30), &Notify::new()).await,
            Wait::TimedOut
        );

        let cancel = Arc::new(Notify::new());
        let trigger = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(50)).await;
            trigger.notify_one();
        });
        let long = Duration::from_secs(30);
        assert_eq!(
            wait_until(never, long, long, &cancel).await,
            Wait::Cancelled
        );
    }

    #[test]
    fn kernelspecs_name_the_binary_and_the_connection_file() {
        let rust = rust_kernelspec(Path::new("/h/.cargo/bin/evcxr_jupyter"));
        assert_eq!(rust["argv"][0], "/h/.cargo/bin/evcxr_jupyter");
        assert_eq!(rust["argv"][1], "--control_file");
        assert_eq!(rust["argv"][2], "{connection_file}");
        assert_eq!(rust["language"], "rust");
        assert_eq!(rust["interrupt_mode"], "message");

        let python = python_kernelspec(Path::new("/app/python/venv/bin/python"));
        assert_eq!(python["argv"][0], "/app/python/venv/bin/python");
        assert_eq!(python["argv"][1], "-m");
        assert_eq!(python["argv"][2], "ipykernel_launcher");
        assert_eq!(python["argv"][4], "{connection_file}");
        assert_eq!(python["language"], "python");
    }

    #[tokio::test]
    async fn registering_python_needs_the_environment_and_writes_only_in_the_app_folder()
    -> TestResult {
        let app = tempfile::tempdir()?;
        let events = run(&["python-register"], app.path()).await?;
        assert!(output(&events).contains("not set up yet"));
        assert!(matches!(
            events.last(),
            Some(SetupEvent::Done { ok: false, .. })
        ));
        assert!(!app.path().join("kernels").exists());

        fake_executable(&venv_dir(app.path()).join("bin/python"))?;
        let events = run(&["python-register"], app.path()).await?;
        assert!(matches!(
            events.last(),
            Some(SetupEvent::Done { ok: true, .. })
        ));
        let spec: Value = serde_json::from_slice(&std::fs::read(
            app.path().join("kernels/python3/kernel.json"),
        )?)?;
        assert_eq!(spec["language"], "python");
        assert!(
            spec["argv"][0]
                .as_str()
                .is_some_and(|p| p.ends_with("python/venv/bin/python"))
        );
        assert!(!app.path().join("kernels/python3/kernel.json.tmp").exists());
        Ok(())
    }

    #[tokio::test]
    async fn the_python_environment_needs_uv_and_an_installed_uv_is_kept() -> TestResult {
        let app = tempfile::tempdir()?;
        let events = run(&["python-env"], app.path()).await?;
        assert!(output(&events).contains("uv is not installed"));

        fake_executable(&uv_bin(app.path()))?;
        let events = run(&["uv-install"], app.path()).await?;
        assert!(output(&events).contains("uv is already installed"));
        assert!(matches!(
            events.last(),
            Some(SetupEvent::Done { ok: true, .. })
        ));
        Ok(())
    }

    #[tokio::test]
    async fn unpacking_takes_only_the_uv_binary_out_of_the_release_archive() -> TestResult {
        let app = tempfile::tempdir()?;
        let arch = std::env::consts::ARCH;
        let release = app.path().join(format!("uv-{arch}-apple-darwin"));
        std::fs::create_dir_all(&release)?;
        fake_executable(&release.join("uv"))?;
        fake_executable(&release.join("uvx"))?;
        let archive = app.path().join("uv.tar.gz");
        let packed = std::process::Command::new("/usr/bin/tar")
            .arg("-czf")
            .arg(&archive)
            .arg("-C")
            .arg(app.path())
            .arg(format!("uv-{arch}-apple-darwin"))
            .status()?;
        assert!(packed.success());

        let cancel = Notify::new();
        let mut emit = |_| {};
        let mut ctx = Ctx {
            app: app.path(),
            step: "uv-install",
            cancel: &cancel,
            emit: &mut emit,
        };
        assert!(matches!(
            unpack_uv(&mut ctx, &archive, arch).await,
            Outcome::Succeeded
        ));
        assert!(is_executable(&uv_bin(app.path())));
        assert!(!tools_dir(app.path()).join("uvx").exists());
        Ok(())
    }

    /// Downloads uv and a standalone Python for real, then imports ipykernel from the new environment.
    #[tokio::test]
    #[ignore = "downloads uv and Python from the network"]
    async fn python_setup_end_to_end() -> TestResult {
        let app = tempfile::tempdir()?;
        let events = run(&["uv-install", "python-env", "python-register"], app.path()).await?;
        let log = output(&events);
        assert!(
            matches!(events.last(), Some(SetupEvent::Done { ok: true, .. })),
            "{log}"
        );
        assert!(log.contains("SHA-256 verified"), "{log}");
        let python = venv_dir(app.path()).join("bin/python");
        let imported = std::process::Command::new(&python)
            .args(["-c", "import ipykernel"])
            .status()?;
        assert!(imported.success());
        let spec: Value = serde_json::from_slice(&std::fs::read(
            app.path().join("kernels/python3/kernel.json"),
        )?)?;
        // The registered kernelspec starts a real kernel.
        let session = crate::session::Session::start("python3", spec, &[]).await?;
        session.stop().await;
        Ok(())
    }

    /// Every pinned checksum matches the file the pinned URL serves, for both architectures.
    #[tokio::test]
    #[ignore = "downloads rustup-init and uv for both architectures"]
    async fn pinned_checksums_match_the_published_files() -> TestResult {
        let dir = tempfile::tempdir()?;
        for (arch, sha) in RUSTUP_INIT_SHA256 {
            assert!(
                fetch_verified(
                    &rustup_url(arch),
                    sha,
                    &dir.path().join(format!("rustup-{arch}")),
                    &Notify::new(),
                    |_| {}
                )
                .await?
            );
        }
        for (arch, sha) in UV_SHA256 {
            assert!(
                fetch_verified(
                    &uv_url(arch),
                    sha,
                    &dir.path().join(format!("uv-{arch}")),
                    &Notify::new(),
                    |_| {}
                )
                .await?
            );
        }
        Ok(())
    }
}
