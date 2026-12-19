//! The Deno kernel (`deno jupyter`) behind TypeScript and JavaScript cells, and its Doctor check.

use std::path::PathBuf;
use std::time::Duration;

use kernbook_core::{CheckSeverity, DoctorCheck};
use serde_json::json;

use crate::{evcxr_config, toolpath};

/// Kernel name the pool and `ensure_session` use for `ts` and `js` cells.
pub const KERNEL: &str = "deno";

/// `deno jupyter` first shipped in 1.37.
const MIN_VERSION: (u32, u32, u32) = (1, 37, 0);
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

/// Kernbook's own Deno cache (`~/Library/Caches/kernbook/deno` on macOS), so npm and remote imports
/// are shared by the kernel and by background tasks without touching the user's `DENO_DIR`.
pub(crate) fn managed_deno_dir() -> Option<PathBuf> {
    let evcxr = evcxr_config::shared_cache_dir()?;
    Some(evcxr.parent()?.join("kernbook").join("deno"))
}

/// `(major, minor, patch)` from the first line of `deno --version` (`deno 2.9.9 (stable, ...)`).
pub fn parse_deno_version(output: &str) -> Option<(u32, u32, u32)> {
    let version = output.lines().next()?.strip_prefix("deno ")?;
    let version = version.split_whitespace().next()?;
    let mut parts = version.splitn(3, '.');
    let mut next = || -> Option<u32> {
        let digits: String = parts
            .next()?
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        digits.parse().ok()
    };
    Some((next()?, next()?, next()?))
}

async fn deno_version_output() -> Option<String> {
    let mut cmd = toolpath::command("deno");
    cmd.arg("--version").kill_on_drop(true);
    let out = tokio::time::timeout(VERSION_TIMEOUT, cmd.output())
        .await
        .ok()?
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The kernelspec that launches `deno jupyter --kernel --conn {connection_file}`; `None` when Deno is
/// missing or too old. Carries `env` (`DENO_DIR`) and `interrupt_mode: "message"`: a SIGINT kills the kernel.
pub fn kernelspec() -> Option<serde_json::Value> {
    let path = toolpath::find_tool("deno")?;
    let output = std::process::Command::new(&path)
        .arg("--version")
        .output()
        .ok()?;
    let version = parse_deno_version(&String::from_utf8_lossy(&output.stdout))?;
    (version >= MIN_VERSION).then(|| spec_for(&path.to_string_lossy(), managed_deno_dir()))
}

fn spec_for(deno: &str, deno_dir: Option<PathBuf>) -> serde_json::Value {
    let env = deno_dir
        .map(|dir| json!({ "DENO_DIR": dir.to_string_lossy() }))
        .unwrap_or_else(|| json!({}));
    json!({
        "argv": [deno, "jupyter", "--kernel", "--conn", "{connection_file}"],
        "display_name": "Deno",
        "language": "typescript",
        "interrupt_mode": "message",
        "env": env,
    })
}

/// The `deno_runtime` Doctor check. Never an error: a missing Deno must not block other languages.
pub async fn check() -> DoctorCheck {
    check_from(deno_version_output().await)
}

fn check_from(version_output: Option<String>) -> DoctorCheck {
    let mut check = DoctorCheck {
        id: "deno_runtime".into(),
        title: "Deno".into(),
        detail: String::new(),
        badge: "Verified".into(),
        severity: CheckSeverity::Ok,
        language: Some("typescript".into()),
        requires: None,
        remediation_cmd: None,
        fix_steps: vec![],
    };
    let version = version_output.as_deref().and_then(parse_deno_version);
    match version {
        Some(v) if v >= MIN_VERSION => {
            check.title = format!("Deno {}.{}.{}", v.0, v.1, v.2);
            check.detail = "TypeScript and JavaScript kernel (deno jupyter) ready".into();
        }
        Some(v) => {
            check.title = format!("Deno {}.{}.{}", v.0, v.1, v.2);
            check.detail = "Deno 1.37 or newer is needed for the Jupyter kernel".into();
            check.badge = "Outdated".into();
            check.severity = CheckSeverity::Warning;
            check.remediation_cmd = Some("deno upgrade".into());
        }
        None => {
            check.detail = "Deno is needed for TypeScript and JavaScript cells".into();
            check.badge = "Missing".into();
            check.severity = CheckSeverity::Warning;
            check.remediation_cmd = Some(
                if cfg!(target_os = "macos") {
                    "brew install deno"
                } else {
                    "curl -fsSL https://deno.land/install.sh | sh"
                }
                .into(),
            );
        }
    }
    // The pinned installer replaces a missing or outdated Deno; its builds are macOS only.
    if check.severity != CheckSeverity::Ok && cfg!(target_os = "macos") {
        check.fix_steps = vec!["deno-install".into()];
    }
    check
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_deno_version_line() {
        let out = "deno 2.9.9 (stable, release, aarch64-apple-darwin)\nv8 14.0\ntypescript 5.9\n";
        assert_eq!(parse_deno_version(out), Some((2, 9, 9)));
        assert_eq!(parse_deno_version("deno 2.0.0-rc.1 (rc)"), Some((2, 0, 0)));
        assert_eq!(parse_deno_version("deno 1.36.4"), Some((1, 36, 4)));
        assert_eq!(parse_deno_version("node v22"), None);
        assert_eq!(parse_deno_version(""), None);
    }

    #[test]
    fn the_check_never_blocks_other_languages() {
        let ok = check_from(Some("deno 2.9.9 (stable)".into()));
        assert_eq!(ok.id, "deno_runtime");
        assert_eq!(ok.title, "Deno 2.9.9");
        assert_eq!(ok.badge, "Verified");
        assert_eq!(ok.severity, CheckSeverity::Ok);
        assert_eq!(ok.language.as_deref(), Some("typescript"));
        assert!(ok.remediation_cmd.is_none() && ok.fix_steps.is_empty());

        let old = check_from(Some("deno 1.36.0 (stable)".into()));
        assert_eq!(old.badge, "Outdated");
        assert_eq!(old.severity, CheckSeverity::Warning);
        assert_eq!(old.remediation_cmd.as_deref(), Some("deno upgrade"));

        let missing = check_from(None);
        assert_eq!(missing.badge, "Missing");
        assert_eq!(missing.severity, CheckSeverity::Warning);
        assert!(missing.remediation_cmd.is_some());
        // Auto-Configure installs the pinned Deno on macOS, for a missing or an outdated one alike.
        let expected: Vec<String> = if cfg!(target_os = "macos") {
            vec!["deno-install".into()]
        } else {
            Vec::new()
        };
        assert_eq!(missing.fix_steps, expected);
        assert_eq!(old.fix_steps, expected);
    }

    #[test]
    fn the_kernelspec_uses_message_interrupts_and_a_managed_cache() {
        let spec = spec_for("/opt/homebrew/bin/deno", managed_deno_dir());
        assert_eq!(
            spec["argv"],
            json!([
                "/opt/homebrew/bin/deno",
                "jupyter",
                "--kernel",
                "--conn",
                "{connection_file}"
            ])
        );
        assert_eq!(spec["interrupt_mode"], "message");
        assert_eq!(spec["language"], "typescript");
        let dir = spec["env"]["DENO_DIR"].as_str().unwrap();
        assert!(dir.ends_with("kernbook/deno"), "{dir}");
        // Only the cache location: no secret ever reaches the kernelspec.
        assert_eq!(spec["env"].as_object().unwrap().len(), 1);
    }

    /// Needs `deno`; run with `--ignored`.
    #[tokio::test]
    #[ignore = "needs deno"]
    async fn runs_typescript_cells_and_interrupts_without_losing_the_kernel() {
        use crate::session::Session;
        use kernbook_core::ExecutionEvent;

        let kernel_pids = || -> Vec<String> {
            let out = std::process::Command::new("pgrep")
                .args(["-f", "deno jupyter --kernel"])
                .output()
                .unwrap();
            String::from_utf8_lossy(&out.stdout)
                .split_whitespace()
                .map(str::to_owned)
                .collect()
        };
        let before = kernel_pids();
        let spec = kernelspec().unwrap();
        let session = Session::start(KERNEL, spec, &[]).await.unwrap();
        let run = async |code: &str| {
            let mut events = Vec::new();
            session.execute(code, |e| events.push(e)).await.unwrap();
            events
        };

        let events = run("const x: number = 21 * 2; x").await;
        assert!(
            events.iter().any(|e| matches!(
                e, ExecutionEvent::ExecuteResult { data, .. }
                    if data["text/plain"].as_str().is_some_and(|t| t.contains("42"))
            )),
            "{events:?}"
        );
        let events = run("x + 1").await;
        assert!(
            events.iter().any(|e| matches!(
                e, ExecutionEvent::ExecuteResult { data, .. }
                    if data["text/plain"].as_str().is_some_and(|t| t.contains("43"))
            )),
            "{events:?}"
        );
        let events = run(r#"Deno.jupyter.display({"text/html": "<i>x</i>"}, {raw: true})"#).await;
        assert!(
            events.iter().any(|e| matches!(
                e, ExecutionEvent::RichOutput { mime, .. } if mime == "text/html"
            )),
            "{events:?}"
        );

        let started = std::time::Instant::now();
        let spinner = async {
            let mut events = Vec::new();
            session
                .execute("while (true) {}", |e| events.push(e))
                .await
                .unwrap();
            events
        };
        let interrupter = async {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            session.interrupt().await
        };
        let (events, interrupted) = tokio::join!(spinner, interrupter);
        interrupted.unwrap();
        assert!(started.elapsed() < Duration::from_secs(10));
        assert!(
            events.iter().any(|e| matches!(
                e, ExecutionEvent::Error { ename, .. } if ename == "KeyboardInterrupt"
            )),
            "{events:?}"
        );
        println!("interrupt events: {events:?}");

        // The kernel survives and keeps its state.
        assert!(session.is_alive().await);
        let events = run("x").await;
        assert!(
            events.iter().any(|e| matches!(
                e, ExecutionEvent::ExecuteResult { data, .. }
                    if data["text/plain"].as_str().is_some_and(|t| t.contains("42"))
            )),
            "{events:?}"
        );

        // The kernels this test started are gone after stop.
        let mine: Vec<String> = kernel_pids()
            .into_iter()
            .filter(|p| !before.contains(p))
            .collect();
        assert!(!mine.is_empty());
        session.stop().await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        let left: Vec<String> = kernel_pids()
            .into_iter()
            .filter(|p| mine.contains(p))
            .collect();
        assert!(left.is_empty(), "left over: {left:?}");
    }
}
