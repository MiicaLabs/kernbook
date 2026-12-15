//! Linux-specific Doctor checks: the Secret Service that holds the secrets, and the linker EvCxR uses.
//! On other systems both checks are reported as `not_applicable`, which the UI hides.

use std::ffi::OsStr;

use kernbook_core::{CheckSeverity, DoctorCheck};

use crate::toolpath::is_executable;

pub const SECRET_SERVICE_CHECK_ID: &str = "secret_service_status";
pub const LINKER_CHECK_ID: &str = "linux_linker_status";
#[cfg(not(target_os = "linux"))]
const NOT_APPLICABLE: &str = "not_applicable";

/// The linker found first, fastest first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Linker {
    Mold,
    Lld,
    Ld,
}

/// Whether something answers as `org.freedesktop.secrets` on the session bus.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SecretServiceState {
    Available,
    /// The reason it could not be reached.
    Unavailable(String),
}

/// Both Linux checks. Opens a D-Bus connection to probe the Secret Service, so call it off the async threads.
pub fn linux_checks() -> Vec<DoctorCheck> {
    #[cfg(target_os = "linux")]
    {
        let path = crate::toolpath::augmented_path();
        vec![
            secret_service_check(probe_secret_service()),
            linker_check(detect_linker(&path)),
        ]
    }
    #[cfg(not(target_os = "linux"))]
    {
        vec![
            not_applicable(SECRET_SERVICE_CHECK_ID),
            not_applicable(LINKER_CHECK_ID),
        ]
    }
}

/// Reads a throwaway entry through the same store the app saves secrets in: a missing entry proves the
/// store answers, while a connection or access failure means no Secret Service is running.
#[cfg(target_os = "linux")]
fn probe_secret_service() -> SecretServiceState {
    let probe = keyring::Entry::new("dev.kernbook.doctor", "secret-service-probe")
        .and_then(|entry| entry.get_password());
    match probe {
        Err(keyring::Error::PlatformFailure(e) | keyring::Error::NoStorageAccess(e)) => {
            SecretServiceState::Unavailable(e.to_string())
        }
        _ => SecretServiceState::Available,
    }
}

/// `mold`, then `lld`, then GNU `ld`, looked up in `path`.
pub fn detect_linker(path: &OsStr) -> Option<Linker> {
    let found = |name: &str| std::env::split_paths(path).any(|dir| is_executable(&dir.join(name)));
    if found("mold") {
        Some(Linker::Mold)
    } else if found("ld.lld") {
        Some(Linker::Lld)
    } else if found("ld") {
        Some(Linker::Ld)
    } else {
        None
    }
}

pub fn secret_service_check(state: SecretServiceState) -> DoctorCheck {
    let (badge, severity, detail, remediation_cmd) = match state {
        SecretServiceState::Available => (
            "available",
            CheckSeverity::Ok,
            "A Secret Service provider (GNOME Keyring or KWallet) answers on the session bus."
                .to_owned(),
            None,
        ),
        SecretServiceState::Unavailable(reason) => (
            "unavailable",
            CheckSeverity::Warning,
            format!(
                "No Secret Service answers on the session bus ({reason}). Secrets cannot be saved until one runs; kernbook never stores them in plain text. Install and start gnome-keyring or KWallet, then sign in again."
            ),
            Some("sudo apt install gnome-keyring".to_owned()),
        ),
    };
    check(
        SECRET_SERVICE_CHECK_ID,
        "Secret Service",
        detail,
        badge,
        severity,
        remediation_cmd,
    )
}

pub fn linker_check(linker: Option<Linker>) -> DoctorCheck {
    let (badge, severity, detail, remediation_cmd) = match linker {
        Some(Linker::Mold) => (
            "mold",
            CheckSeverity::Ok,
            "mold links Rust cells fastest.",
            None,
        ),
        Some(Linker::Lld) => (
            "lld",
            CheckSeverity::Ok,
            "lld links Rust cells quickly.",
            None,
        ),
        Some(Linker::Ld) => (
            "ld",
            CheckSeverity::Ok,
            "GNU ld works but links slowly. Installing mold or lld speeds up Rust cells.",
            Some("sudo apt install mold"),
        ),
        None => (
            "ld",
            CheckSeverity::Warning,
            "No linker found on PATH, so Rust cells cannot link. Install a C toolchain.",
            Some("sudo apt install build-essential"),
        ),
    };
    check(
        LINKER_CHECK_ID,
        "Linker",
        detail.to_owned(),
        badge,
        severity,
        remediation_cmd.map(str::to_owned),
    )
}

#[cfg(not(target_os = "linux"))]
fn not_applicable(id: &str) -> DoctorCheck {
    check(
        id,
        id,
        String::new(),
        NOT_APPLICABLE,
        CheckSeverity::Ok,
        None,
    )
}

fn check(
    id: &str,
    title: &str,
    detail: String,
    badge: &str,
    severity: CheckSeverity,
    remediation_cmd: Option<String>,
) -> DoctorCheck {
    DoctorCheck {
        id: id.into(),
        title: title.into(),
        detail,
        badge: badge.into(),
        severity,
        language: None,
        requires: None,
        remediation_cmd,
        fix_steps: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::path::Path;

    fn path_with(tools: &[&str]) -> Result<(tempfile::TempDir, std::ffi::OsString), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        for tool in tools {
            let file = dir.path().join(tool);
            std::fs::write(&file, "#!/bin/sh\n").map_err(|e| e.to_string())?;
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755))
                .map_err(|e| e.to_string())?;
        }
        let path = dir.path().as_os_str().to_owned();
        Ok((dir, path))
    }

    #[test]
    fn the_fastest_linker_on_path_wins() -> Result<(), String> {
        for (tools, want) in [
            (&["ld", "ld.lld", "mold"][..], Some(Linker::Mold)),
            (&["ld", "ld.lld"][..], Some(Linker::Lld)),
            (&["ld"][..], Some(Linker::Ld)),
            (&[][..], None),
        ] {
            let (_dir, path) = path_with(tools)?;
            assert_eq!(detect_linker(&path), want, "{tools:?}");
        }
        Ok(())
    }

    #[test]
    fn a_non_executable_file_is_not_a_linker() -> Result<(), String> {
        let (dir, path) = path_with(&[])?;
        std::fs::write(Path::new(dir.path()).join("mold"), "").map_err(|e| e.to_string())?;
        assert_eq!(detect_linker(&path), None);
        Ok(())
    }

    #[test]
    fn linker_badges_follow_the_contract() {
        for (linker, badge, severity) in [
            (Some(Linker::Mold), "mold", CheckSeverity::Ok),
            (Some(Linker::Lld), "lld", CheckSeverity::Ok),
            (Some(Linker::Ld), "ld", CheckSeverity::Ok),
            (None, "ld", CheckSeverity::Warning),
        ] {
            let c = linker_check(linker);
            assert_eq!((c.id.as_str(), c.badge.as_str()), (LINKER_CHECK_ID, badge));
            assert_eq!(c.severity, severity);
        }
        // Only GNU ld gets a hint to install a faster linker.
        assert!(linker_check(Some(Linker::Ld)).remediation_cmd.is_some());
        assert!(linker_check(Some(Linker::Mold)).remediation_cmd.is_none());
    }

    #[test]
    fn an_unreachable_secret_service_warns_and_never_suggests_plaintext() {
        let up = secret_service_check(SecretServiceState::Available);
        assert_eq!(up.badge, "available");
        assert_eq!(up.severity, CheckSeverity::Ok);

        let down = secret_service_check(SecretServiceState::Unavailable("no bus".into()));
        assert_eq!(down.id, SECRET_SERVICE_CHECK_ID);
        assert_eq!(down.badge, "unavailable");
        assert_eq!(down.severity, CheckSeverity::Warning);
        assert!(down.detail.contains("no bus") && down.detail.contains("never stores"));
        assert!(
            down.remediation_cmd
                .is_some_and(|c| c.contains("gnome-keyring"))
        );
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn off_linux_both_checks_are_hidden_not_applicable() {
        let checks = linux_checks();
        let ids: Vec<_> = checks.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, [SECRET_SERVICE_CHECK_ID, LINKER_CHECK_ID]);
        assert!(
            checks
                .iter()
                .all(|c| c.badge == NOT_APPLICABLE && c.severity == CheckSeverity::Ok)
        );
    }
}
