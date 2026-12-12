use kernbook_core::{CheckSeverity, DoctorCheck};
use tokio::process::Command;

pub async fn run_environment_checks() -> Vec<DoctorCheck> {
    let mut checks = Vec::new();

    // 1. rustc version
    match run_version("rustc", &["--version"]).await {
        Ok(ver) => checks.push(DoctorCheck {
            id: "rustc".into(),
            title: ver,
            detail: "Active Rust compiler detected on PATH".into(),
            badge: "Verified".into(),
            severity: CheckSeverity::Ok,
            remediation_cmd: None,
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
        }),
    }

    // 2. rust-src component
    let has_rust_src = run_version("rustup", &["component", "list", "--installed"])
        .await
        .is_ok_and(|out| out.lines().any(|l| l.starts_with("rust-src")));
    checks.push(DoctorCheck {
        id: "rust-src".into(),
        title: "rust-src component".into(),
        detail: "Required for EvCxR & completions".into(),
        badge: if has_rust_src { "Installed" } else { "Missing" }.into(),
        severity: if has_rust_src {
            CheckSeverity::Ok
        } else {
            CheckSeverity::Warning
        },
        remediation_cmd: (!has_rust_src).then(|| "rustup component add rust-src".into()),
    });

    // 3. evcxr_jupyter
    match run_version("evcxr_jupyter", &["--version"]).await {
        Ok(ver) => checks.push(DoctorCheck {
            id: "evcxr".into(),
            title: ver,
            detail: "Rust ZeroMQ kernel available".into(),
            badge: "Ready".into(),
            severity: CheckSeverity::Ok,
            remediation_cmd: None,
        }),
        Err(_) => checks.push(DoctorCheck {
            id: "evcxr".into(),
            title: "evcxr_jupyter".into(),
            detail: "Rust Jupyter kernel not installed".into(),
            badge: "Missing".into(),
            severity: CheckSeverity::Error,
            remediation_cmd: Some(
                "cargo install --locked evcxr_jupyter && evcxr_jupyter --install".into(),
            ),
        }),
    }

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
    });

    checks
}

async fn run_version(program: &str, args: &[&str]) -> Result<String, std::io::Error> {
    let out = Command::new(program).args(args).output().await?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(std::io::Error::other("non-zero exit"))
    }
}
