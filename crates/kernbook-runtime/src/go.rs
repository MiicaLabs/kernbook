//! The Go kernel (`gonb`) and the Go toolchain, with their Doctor checks.

use std::ffi::OsStr;

use kernbook_core::{CheckSeverity, DoctorCheck};

use crate::toolpath;

/// Kernel name the pool and `ensure_session` use for `go` cells.
pub const KERNEL: &str = "gonb";

/// Programs `gonb` needs on `PATH` to install and run cells.
const KERNEL_TOOLS: [&str; 3] = ["gonb", "goimports", "gopls"];

const INSTALL_KERNEL: &str = "go install github.com/janpfeifer/gonb@latest && go install golang.org/x/tools/cmd/goimports@latest && go install golang.org/x/tools/gopls@latest";

/// The kernelspec that launches `gonb --kernel {connection_file}`; `None` when `gonb` is missing.
/// Carries `interrupt_mode: "message"`. `gonb` finds `go`, `goimports` and `gopls` through the `PATH`
/// the session gives every kernel.
pub fn kernelspec() -> Option<serde_json::Value> {
    let gonb = toolpath::find_tool(KERNEL)?;
    Some(serde_json::json!({
        "argv": [gonb, "--kernel", "{connection_file}"],
        "display_name": "Go (gonb)",
        "language": "go",
        "interrupt_mode": "message",
    }))
}

/// The version number of `go version` output (`go version go1.27.4 darwin/arm64` gives `1.27.4`), without
/// any `rc`/`beta` suffix so it is valid in a `go.mod` `go` line.
pub(crate) fn parse_go_version(output: &str) -> Option<String> {
    let token = output.split_whitespace().nth(2)?.strip_prefix("go")?;
    let version: String = token
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    version
        .starts_with(|c: char| c.is_ascii_digit())
        .then_some(version)
}

async fn go_version() -> Option<String> {
    let out = toolpath::command("go").arg("version").output().await.ok()?;
    parse_go_version(&String::from_utf8_lossy(&out.stdout))
}

/// The kernel's programs that `path` does not hold.
fn missing_tools_from(path: &OsStr) -> Vec<&'static str> {
    KERNEL_TOOLS
        .into_iter()
        .filter(|name| {
            !std::env::split_paths(path).any(|dir| toolpath::is_executable(&dir.join(name)))
        })
        .collect()
}

/// The Auto-Configure step that repairs a failing check; its installers are macOS builds only.
fn auto_configure(failing: bool, step: &str) -> Vec<String> {
    if failing && cfg!(target_os = "macos") {
        vec![step.into()]
    } else {
        Vec::new()
    }
}

fn go_install_hint() -> String {
    if cfg!(target_os = "macos") {
        "brew install go".into()
    } else {
        "Install Go from https://go.dev/dl".into()
    }
}

fn toolchain_check(version: Option<&str>) -> DoctorCheck {
    let found = version.is_some();
    DoctorCheck {
        id: "go_toolchain".into(),
        title: version.map_or_else(|| "Go".into(), |v| format!("Go {v}")),
        detail: if found {
            "Go toolchain detected".into()
        } else {
            "Go is needed to run and build Go cells".into()
        },
        badge: if found { "Verified" } else { "Missing" }.into(),
        severity: if found {
            CheckSeverity::Ok
        } else {
            CheckSeverity::Warning
        },
        language: Some("go".into()),
        requires: None,
        remediation_cmd: (!found).then(go_install_hint),
        fix_steps: auto_configure(!found, "go-install"),
    }
}

fn kernel_check(go_found: bool, missing: &[&str]) -> DoctorCheck {
    let ready = go_found && missing.is_empty();
    let detail = if !go_found {
        "Install Go first".into()
    } else if ready {
        "gonb, goimports and gopls found".into()
    } else {
        format!("Missing: {}", missing.join(", "))
    };
    DoctorCheck {
        id: "gonb_kernel".into(),
        title: "Go kernel (gonb)".into(),
        detail,
        badge: if ready { "Ready" } else { "Missing" }.into(),
        severity: if ready {
            CheckSeverity::Ok
        } else {
            CheckSeverity::Warning
        },
        language: Some("go".into()),
        requires: Some("go_toolchain".into()),
        remediation_cmd: (go_found && !ready).then(|| INSTALL_KERNEL.into()),
        fix_steps: auto_configure(!ready, "gonb-install"),
    }
}

/// The `go_toolchain` and `gonb_kernel` Doctor checks.
pub async fn checks() -> Vec<DoctorCheck> {
    let version = go_version().await;
    let missing = missing_tools_from(&toolpath::augmented_path());
    vec![
        toolchain_check(version.as_deref()),
        kernel_check(version.is_some(), &missing),
    ]
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use crate::session::Session;
    use kernbook_core::{ExecutionEvent, StreamKind};
    use std::os::unix::fs::PermissionsExt;
    use std::time::Duration;

    #[test]
    fn auto_configure_installs_go_then_the_kernel_on_macos() {
        let step = |name: &str| -> Vec<String> {
            if cfg!(target_os = "macos") {
                vec![name.into()]
            } else {
                Vec::new()
            }
        };
        assert_eq!(toolchain_check(None).fix_steps, step("go-install"));
        assert!(toolchain_check(Some("1.27.5")).fix_steps.is_empty());
        assert_eq!(
            kernel_check(false, &KERNEL_TOOLS).fix_steps,
            step("gonb-install")
        );
        assert_eq!(
            kernel_check(true, &["gopls"]).fix_steps,
            step("gonb-install")
        );
        assert!(kernel_check(true, &[]).fix_steps.is_empty());
    }

    #[test]
    fn go_version_is_parsed() {
        let parse = parse_go_version;
        assert_eq!(
            parse("go version go1.27.4 darwin/arm64\n").as_deref(),
            Some("1.27.4")
        );
        assert_eq!(
            parse("go version go1.22 linux/amd64").as_deref(),
            Some("1.22")
        );
        assert_eq!(
            parse("go version go1.23rc2 linux/amd64").as_deref(),
            Some("1.23")
        );
        assert_eq!(parse("go version devel +abc linux/amd64"), None);
        assert_eq!(parse(""), None);
    }

    #[test]
    fn toolchain_states() {
        let ok = toolchain_check(Some("1.27.4"));
        assert_eq!(
            (ok.title.as_str(), ok.severity),
            ("Go 1.27.4", CheckSeverity::Ok)
        );
        assert!(ok.remediation_cmd.is_none());
        let missing = toolchain_check(None);
        assert_eq!(missing.severity, CheckSeverity::Warning);
        assert_eq!(missing.badge, "Missing");
        assert!(missing.remediation_cmd.is_some());
        assert_eq!(missing.language.as_deref(), Some("go"));
    }

    #[test]
    fn kernel_states() {
        let ready = kernel_check(true, &[]);
        assert_eq!(ready.severity, CheckSeverity::Ok);
        assert_eq!(ready.requires.as_deref(), Some("go_toolchain"));

        let no_gopls = kernel_check(true, &["gopls"]);
        assert_eq!(no_gopls.severity, CheckSeverity::Warning);
        assert!(no_gopls.detail.contains("gopls"));
        let cmd = no_gopls.remediation_cmd.unwrap();
        assert_eq!(cmd.matches("go install").count(), 3);
        assert_eq!(cmd.matches(" && ").count(), 2);

        let no_go = kernel_check(false, &["gonb", "goimports", "gopls"]);
        assert_eq!(no_go.severity, CheckSeverity::Warning);
        assert_eq!(no_go.badge, "Missing");
    }

    #[test]
    fn tools_in_home_go_bin_are_found_under_a_minimal_path() {
        let home = tempfile::tempdir().unwrap();
        let bin = home.path().join("go/bin");
        std::fs::create_dir_all(&bin).unwrap();
        for name in ["gonb", "goimports"] {
            let file = bin.join(name);
            std::fs::write(&file, "#!/bin/sh\n").unwrap();
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let minimal = OsStr::new("/usr/bin:/bin");
        let path = toolpath::augmented_path_from(Some(home.path()), minimal);
        assert_eq!(missing_tools_from(&path), ["gopls"]);
        assert_eq!(missing_tools_from(minimal).len(), 3);
    }

    #[test]
    fn kernelspec_has_the_launch_shape() {
        let Some(spec) = kernelspec() else {
            return;
        };
        let argv = spec["argv"].as_array().unwrap();
        assert!(argv[0].as_str().unwrap().ends_with("gonb"));
        assert_eq!(argv[1], "--kernel");
        assert_eq!(argv[2], "{connection_file}");
        assert_eq!(spec["interrupt_mode"], "message");
        assert_eq!(spec["language"], "go");
    }

    fn alive(pid: u32) -> bool {
        std::process::Command::new("kill")
            .args(["-0", &pid.to_string()])
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    }

    /// The pids of every running `gonb` kernel started by an app session (its connection file is `kernbook-*.json`).
    fn gonb_pids() -> Vec<u32> {
        let out = std::process::Command::new("ps")
            .args(["-axo", "pid=,command="])
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .filter(|l| l.contains("gonb --kernel") && l.contains("/kernbook-"))
            .filter_map(|l| l.split_whitespace().next()?.parse().ok())
            .collect()
    }

    async fn run(session: &Session, code: &str) -> Vec<ExecutionEvent> {
        let mut events = Vec::new();
        session.execute(code, |e| events.push(e)).await.unwrap();
        events
    }

    fn has_stdout(events: &[ExecutionEvent], text: &str) -> bool {
        events.iter().any(|e| {
            matches!(e, ExecutionEvent::Stream { stream: StreamKind::Stdout, text: t } if t.contains(text))
        })
    }

    /// Needs `go`, `gonb`, `goimports` and `gopls` (downloads `gonbui` on first use); run with `--ignored`.
    #[tokio::test]
    #[ignore = "needs gonb, goimports and gopls"]
    async fn gonb_keeps_state_interrupts_and_leaves_no_process() {
        let before = gonb_pids();
        let started = std::time::Instant::now();
        let session = Session::start(KERNEL, kernelspec().unwrap(), &[])
            .await
            .unwrap();
        eprintln!("gonb ready in {:?}", started.elapsed());

        run(&session, "var x = 21*2").await;
        let events = run(&session, "import \"fmt\"\n%%\nfmt.Println(x)").await;
        assert!(has_stdout(&events, "42"), "{events:?}");

        let events = run(
            &session,
            "import \"github.com/janpfeifer/gonb/gonbui\"\n%%\ngonbui.DisplayHTML(\"<b>hi</b>\")",
        )
        .await;
        assert!(format!("{events:?}").contains("text/html"), "{events:?}");

        let mut events = Vec::new();
        let busy = session.execute("%%\nfor {}", |e| events.push(e));
        let mut tree = Vec::new();
        let interrupter = async {
            tokio::time::sleep(Duration::from_secs(4)).await;
            // gonb, its gopls, the compiled cell binary: everything this kernel has running now.
            let gonb = *gonb_pids().iter().find(|p| !before.contains(p)).unwrap();
            tree = std::iter::once(gonb)
                .chain(crate::session::descendants(gonb))
                .collect::<Vec<_>>();
            session.interrupt().await
        };
        let (executed, interrupted) = tokio::join!(busy, interrupter);
        executed.unwrap();
        interrupted.unwrap();
        eprintln!("interrupt events: {events:?}");
        eprintln!("kernel tree: {tree:?}");
        assert!(tree.len() >= 3, "expected gonb, gopls and a cell binary");
        assert!(session.is_alive().await);
        let events = run(&session, "%%\nfmt.Println(x + 1)").await;
        assert!(has_stdout(&events, "43"), "{events:?}");

        session.stop().await;
        tokio::time::sleep(Duration::from_millis(500)).await;
        let left: Vec<_> = tree.iter().filter(|p| alive(**p)).collect();
        assert!(left.is_empty(), "processes left: {left:?}");

        kill_group_leaves_no_gopls().await;
    }

    /// A hard kill (pool shutdown, drop) must take `gopls` with it, though it runs in its own process group.
    /// Run after the test above, not beside it: it finds its kernel by diffing the running `gonb` pids.
    async fn kill_group_leaves_no_gopls() {
        let before = gonb_pids();
        let session = Session::start(KERNEL, kernelspec().unwrap(), &[])
            .await
            .unwrap();
        let gonb = *gonb_pids().iter().find(|p| !before.contains(p)).unwrap();
        let tree: Vec<u32> = std::iter::once(gonb)
            .chain(crate::session::descendants(gonb))
            .collect();
        assert!(tree.len() >= 2, "expected gonb and gopls: {tree:?}");
        session.kill_group();
        tokio::time::sleep(Duration::from_millis(500)).await;
        // gonb itself stays a zombie until `stop` waits for it.
        let left: Vec<_> = tree[1..].iter().filter(|p| alive(**p)).collect();
        assert!(left.is_empty(), "processes left: {left:?}");
        session.stop().await;
    }
}
