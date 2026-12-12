//! Auto-Configure: runs the fixed set of commands that repair a Rust notebook environment.
//! Only the steps listed in [`STEPS`] can run, with fixed arguments and no shell.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde::Serialize;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::Notify;

use crate::{Error, Result};

struct Step {
    id: &'static str,
    program: &'static str,
    args: &'static [&'static str],
}

/// Every runnable step, in the order they must run (`evcxr-register` needs `evcxr-install`).
const STEPS: [Step; 4] = [
    Step {
        id: "xcode-clt",
        program: "xcode-select",
        args: &["--install"],
    },
    Step {
        id: "rust-src",
        program: "rustup",
        args: &["component", "add", "rust-src"],
    },
    Step {
        id: "evcxr-install",
        program: "cargo",
        args: &["install", "--locked", "evcxr_jupyter"],
    },
    Step {
        id: "evcxr-register",
        program: "evcxr_jupyter",
        args: &["--install"],
    },
];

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

/// Path of `name` on `PATH` or in `~/.cargo/bin`, which a Finder-launched app does not have on `PATH`.
pub fn find_tool(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain(cargo_bin())
        .map(|dir| dir.join(name))
        .find(|p| is_executable(p))
}

pub fn is_executable(path: &Path) -> bool {
    path.metadata()
        .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

fn cargo_bin() -> Option<PathBuf> {
    Some(Path::new(&std::env::var_os("HOME")?).join(".cargo/bin"))
}

/// The requested step ids in run order, or an error naming the first unknown one.
pub fn plan(requested: &[String]) -> Result<Vec<&'static str>> {
    if let Some(unknown) = requested
        .iter()
        .find(|r| !STEPS.iter().any(|s| s.id == r.as_str()))
    {
        return Err(Error::Kernel(format!("unknown setup step: {unknown}")));
    }
    Ok(STEPS
        .iter()
        .filter(|s| requested.iter().any(|r| r == s.id))
        .map(|s| s.id)
        .collect())
}

/// Runs the requested steps in order, stopping at the first failure, and reports through `emit`.
/// Notifying `cancel` kills the running command and ends the run.
pub async fn run_steps(
    requested: &[String],
    cancel: &Notify,
    mut emit: impl FnMut(SetupEvent),
) -> Result<()> {
    let mut ok = true;
    let mut cancelled = false;
    for id in plan(requested)? {
        let Some(step) = STEPS.iter().find(|s| s.id == id) else {
            continue;
        };
        emit(SetupEvent::StepStarted { step: id.into() });
        let outcome = match find_tool(step.program) {
            Some(program) => run_program(&program, step.args, id, cancel, &mut emit).await,
            None => {
                emit(SetupEvent::Output {
                    step: id.into(),
                    stream: "stderr",
                    text: format!("{} not found", step.program),
                });
                Outcome::Failed
            }
        };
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

async fn run_program(
    program: &Path,
    args: &[&str],
    step: &str,
    cancel: &Notify,
    emit: &mut impl FnMut(SetupEvent),
) -> Outcome {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // `cargo install` and `evcxr_jupyter --install` expect `~/.cargo/bin` on PATH.
    if let Some(dir) = cargo_bin() {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let joined = std::env::join_paths(std::iter::once(dir).chain(std::env::split_paths(&path)));
        if let Ok(joined) = joined {
            command.env("PATH", joined);
        }
    }
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(e) => {
            emit(SetupEvent::Output {
                step: step.into(),
                stream: "stderr",
                text: e.to_string(),
            });
            return Outcome::Failed;
        }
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
            () = cancel.notified() => {
                child.kill().await.unwrap_or_default();
                return Outcome::Cancelled;
            }
        };
        match line {
            Ok(Some(text)) => emit(SetupEvent::Output {
                step: step.into(),
                stream,
                text,
            }),
            _ if stream == "stdout" => stdout_open = false,
            _ => stderr_open = false,
        }
    }
    match child.wait().await {
        Ok(status) if status.success() => Outcome::Succeeded,
        _ => Outcome::Failed,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::time::Duration;

    #[test]
    fn plan_orders_dedupes_and_rejects_unknown_steps() {
        let ask = |ids: &[&str]| ids.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let planned = plan(&ask(&[
            "evcxr-register",
            "rust-src",
            "evcxr-install",
            "rust-src",
        ]));
        assert_eq!(
            planned.ok(),
            Some(vec!["rust-src", "evcxr-install", "evcxr-register"])
        );
        assert!(plan(&ask(&["rust-src", "rm -rf /"])).is_err());
    }

    #[tokio::test]
    async fn streams_output_and_reports_exit_status() {
        let cancel = Notify::new();
        let mut lines = Vec::new();
        let script = ["-c", "echo out; echo err >&2; exit 3"];
        let outcome = run_program(Path::new("/bin/sh"), &script, "t", &cancel, &mut |e| {
            if let SetupEvent::Output { stream, text, .. } = e {
                lines.push(format!("{stream}:{text}"));
            }
        })
        .await;
        lines.sort();
        assert!(matches!(outcome, Outcome::Failed));
        assert_eq!(lines, ["stderr:err", "stdout:out"]);
    }

    #[tokio::test]
    async fn cancel_kills_the_running_command() {
        let cancel = Arc::new(Notify::new());
        let trigger = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(100)).await;
            trigger.notify_one();
        });
        let started = std::time::Instant::now();
        let outcome =
            run_program(Path::new("/bin/sleep"), &["30"], "t", &cancel, &mut |_| {}).await;
        assert!(matches!(outcome, Outcome::Cancelled));
        assert!(started.elapsed() < Duration::from_secs(10));
    }
}
