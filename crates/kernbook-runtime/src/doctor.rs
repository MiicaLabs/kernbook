use std::path::{Path, PathBuf};

use kernbook_core::{CheckSeverity, DoctorCheck};

use crate::kernels::{discover_kernels, search_dirs};
use crate::toolpath::{command, find_tool, is_executable};

pub async fn run_environment_checks() -> Vec<DoctorCheck> {
    let mut checks = Vec::new();

    // 1. rustc version
    let rustc = run_version("rustc", &["--version"]).await;
    let has_rustc = rustc.is_ok();
    match rustc {
        Ok(ver) => checks.push(DoctorCheck {
            id: "rustc".into(),
            title: ver,
            detail: "Active Rust compiler detected on PATH".into(),
            badge: "Verified".into(),
            severity: CheckSeverity::Ok,
            remediation_cmd: None,
            fix_steps: Vec::new(),
        }),
        Err(_) => checks.push(DoctorCheck {
            id: "rustc".into(),
            title: "rustc not found".into(),
            detail: "Install Rust toolchain via rustup".into(),
            badge: "Missing".into(),
            severity: CheckSeverity::Error,
            remediation_cmd: Some(
                "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh".into(),
            ),
            fix_steps: Vec::new(),
        }),
    }

    // 2. rust-src component
    let has_rust_src = run_version("rustup", &["component", "list", "--installed"])
        .await
        .is_ok_and(|out| out.lines().any(|l| l.starts_with("rust-src")));
    checks.push(rust_src_check(has_rust_src, has_rustc));

    // 3. evcxr_jupyter: it has no `--version`, so look at the registered kernelspec and the binary.
    checks.push(evcxr_check(
        registered_binary(&search_dirs()),
        find_tool("evcxr_jupyter"),
        has_rustc,
    ));

    // 4. Xcode Command Line Tools (macOS linker)
    let has_clt = run_version("xcode-select", &["-p"]).await.is_ok();
    checks.push(DoctorCheck {
        id: "xcode-clt".into(),
        title: "Xcode Command Line Tools".into(),
        detail: "Apple clang linker ready".into(),
        badge: if has_clt { "Verified" } else { "Missing" }.into(),
        severity: if has_clt {
            CheckSeverity::Ok
        } else {
            CheckSeverity::Error
        },
        remediation_cmd: (!has_clt).then(|| "xcode-select --install".into()),
        fix_steps: if has_clt {
            vec![]
        } else {
            vec!["xcode-clt".into()]
        },
    });

    checks
}

/// The rust-src component is added through `rustup`, so Auto-Configure only offers it once `rustc` is there.
fn rust_src_check(installed: bool, has_rustc: bool) -> DoctorCheck {
    DoctorCheck {
        id: "rust-src".into(),
        title: "rust-src component".into(),
        detail: "Required for EvCxR & completions".into(),
        badge: if installed { "Installed" } else { "Missing" }.into(),
        severity: if installed {
            CheckSeverity::Ok
        } else {
            CheckSeverity::Warning
        },
        remediation_cmd: (!installed).then(|| "rustup component add rust-src".into()),
        fix_steps: if installed || !has_rustc {
            vec![]
        } else {
            vec!["rust-src".into()]
        },
    }
}

/// Binary named by the Rust kernelspec's `argv[0]`, when the kernelspec exists and the binary runs.
fn registered_binary(kernel_dirs: &[PathBuf]) -> Option<PathBuf> {
    let kernel = discover_kernels(kernel_dirs)
        .into_iter()
        .find(|k| k.language == "rust")?;
    let spec: serde_json::Value = serde_json::from_slice(
        &std::fs::read(Path::new(&kernel.spec_dir).join("kernel.json")).ok()?,
    )
    .ok()?;
    let argv0 = spec["argv"][0].as_str()?;
    let binary = if argv0.contains('/') {
        PathBuf::from(argv0)
    } else {
        find_tool(argv0)?
    };
    is_executable(&binary).then_some(binary)
}

/// Ready: kernelspec points at a working binary. Not Registered: binary only. Missing: neither.
/// Without `rustc` no fix step is offered: installing the kernel runs `cargo`, which `rustc`'s toolchain provides.
fn evcxr_check(
    registered: Option<PathBuf>,
    binary: Option<PathBuf>,
    has_rustc: bool,
) -> DoctorCheck {
    let (detail, badge, severity, remediation_cmd, mut fix_steps) = match (registered, binary) {
        (Some(path), _) => (
            format!("Rust ZeroMQ kernel registered • {}", path.display()),
            "Ready",
            CheckSeverity::Ok,
            None,
            vec![],
        ),
        (None, Some(_)) => (
            "Installed but no Rust kernelspec in ~/Library/Jupyter/kernels".into(),
            "Not Registered",
            CheckSeverity::Warning,
            Some("evcxr_jupyter --install".into()),
            vec!["evcxr-register".into()],
        ),
        (None, None) => (
            "Rust Jupyter kernel not installed".into(),
            "Missing",
            CheckSeverity::Error,
            Some("cargo install --locked evcxr_jupyter && evcxr_jupyter --install".into()),
            vec!["evcxr-install".into(), "evcxr-register".into()],
        ),
    };
    if !has_rustc {
        fix_steps.clear();
    }
    DoctorCheck {
        id: "evcxr".into(),
        title: "evcxr_jupyter".into(),
        detail,
        badge: badge.into(),
        severity,
        remediation_cmd,
        fix_steps,
    }
}

async fn run_version(program: &str, args: &[&str]) -> Result<String, std::io::Error> {
    let out = command(program).args(args).output().await?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(std::io::Error::other("non-zero exit"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evcxr_states() {
        let bin = || Some(PathBuf::from("/x/evcxr_jupyter"));
        assert_eq!(evcxr_check(bin(), bin(), true).badge, "Ready");
        assert_eq!(evcxr_check(bin(), None, true).badge, "Ready");
        let unregistered = evcxr_check(None, bin(), true);
        assert_eq!(unregistered.badge, "Not Registered");
        assert_eq!(unregistered.fix_steps, ["evcxr-register"]);
        let missing = evcxr_check(None, None, true);
        assert_eq!(missing.badge, "Missing");
        assert_eq!(missing.fix_steps, ["evcxr-install", "evcxr-register"]);
    }

    #[test]
    fn toolchain_fixes_wait_for_rustc() {
        let no_rustc = evcxr_check(None, None, false);
        assert_eq!(no_rustc.badge, "Missing");
        assert!(no_rustc.fix_steps.is_empty());
        assert!(
            evcxr_check(None, Some(PathBuf::from("/x/evcxr_jupyter")), false)
                .fix_steps
                .is_empty()
        );

        assert!(rust_src_check(false, false).fix_steps.is_empty());
        assert_eq!(rust_src_check(false, true).fix_steps, ["rust-src"]);
        assert!(rust_src_check(true, true).fix_steps.is_empty());
    }

    #[test]
    fn registered_binary_needs_kernelspec_and_executable() {
        let dir = std::env::temp_dir().join(format!("kernbook-doctor-{}", std::process::id()));
        let spec = dir.join("rust");
        std::fs::create_dir_all(&spec).unwrap_or_default();
        let write = |argv0: &str| {
            let json = format!(r#"{{"argv":["{argv0}"],"language":"rust"}}"#);
            std::fs::write(spec.join("kernel.json"), json).unwrap_or_default();
        };
        write("/bin/sh");
        let working = registered_binary(std::slice::from_ref(&dir));
        write("/nonexistent/evcxr_jupyter");
        let broken = registered_binary(std::slice::from_ref(&dir));
        let empty = registered_binary(&[dir.join("none")]);
        std::fs::remove_dir_all(&dir).unwrap_or_default();
        assert_eq!(working, Some(PathBuf::from("/bin/sh")));
        assert!(broken.is_none());
        assert!(empty.is_none());
    }
}
