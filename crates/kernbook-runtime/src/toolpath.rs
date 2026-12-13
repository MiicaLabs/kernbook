//! One resolver for external tools. An app launched from Finder gets a minimal `PATH`
//! (`/usr/bin:/bin:…`), so every lookup and every child process goes through here and sees
//! the same directories. No shell is ever started.

use std::ffi::OsString;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use tokio::process::Command;

/// Install locations a Finder-launched app does not have on `PATH`, relative to `$HOME`.
const HOME_DIRS: [&str; 1] = [".cargo/bin"];
/// Absolute install locations (Homebrew on Apple silicon and Intel).
const SYSTEM_DIRS: [&str; 2] = ["/opt/homebrew/bin", "/usr/local/bin"];

/// `path` followed by the standard tool directories that exist, without duplicates.
pub fn augmented_path_from(home: Option<&Path>, path: &std::ffi::OsStr) -> OsString {
    let extra = home
        .into_iter()
        .flat_map(|h| HOME_DIRS.iter().map(move |d| h.join(d)))
        .chain(SYSTEM_DIRS.iter().map(PathBuf::from))
        .filter(|d| d.is_dir());
    let mut dirs: Vec<PathBuf> = Vec::new();
    for dir in std::env::split_paths(path).chain(extra) {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    std::env::join_paths(dirs).unwrap_or_else(|_| path.to_owned())
}

/// The process `PATH` plus the standard tool directories.
pub fn augmented_path() -> OsString {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    augmented_path_from(
        home.as_deref(),
        &std::env::var_os("PATH").unwrap_or_default(),
    )
}

/// Path of the executable `name` in [`augmented_path`].
pub fn find_tool(name: &str) -> Option<PathBuf> {
    std::env::split_paths(&augmented_path())
        .map(|dir| dir.join(name))
        .find(|p| is_executable(p))
}

/// The folder of the running executable, where Tauri puts the bundled `uv` and `evcxr_jupyter`.
pub fn sidecar_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
        .unwrap_or_default()
}

pub fn is_executable(path: &Path) -> bool {
    path.metadata()
        .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

/// Whether `program args` runs and exits with success.
pub async fn succeeds(program: &str, args: &[&str]) -> bool {
    command(program)
        .args(args)
        .output()
        .await
        .is_ok_and(|out| out.status.success())
}

/// A command for `program` that runs with [`augmented_path`], resolved through it when it is a bare name.
pub fn command(program: impl AsRef<Path>) -> Command {
    let program = program.as_ref();
    let resolved = match program.to_str() {
        Some(name) if !name.contains('/') => find_tool(name),
        _ => None,
    };
    let mut command = Command::new(resolved.as_deref().unwrap_or(program));
    command.env("PATH", augmented_path());
    command
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    type TestResult = std::result::Result<(), Box<dyn std::error::Error>>;

    fn fake_home(tool: &str) -> std::io::Result<tempfile::TempDir> {
        let home = tempfile::tempdir()?;
        let bin = home.path().join(".cargo/bin");
        fs::create_dir_all(&bin)?;
        let file = bin.join(tool);
        fs::write(&file, "#!/bin/sh\necho fake 1.0\n")?;
        fs::set_permissions(&file, fs::Permissions::from_mode(0o755))?;
        Ok(home)
    }

    #[test]
    fn minimal_path_gains_cargo_bin_once() -> TestResult {
        let home = fake_home("rustc")?;
        let minimal = OsString::from("/usr/bin:/bin:/usr/bin");
        let path = augmented_path_from(Some(home.path()), &minimal);
        let dirs: Vec<_> = std::env::split_paths(&path).collect();
        let cargo_bin = home.path().join(".cargo/bin");
        assert_eq!(dirs.iter().filter(|d| **d == cargo_bin).count(), 1);
        assert_eq!(dirs.iter().filter(|d| d.ends_with("usr/bin")).count(), 1);
        assert_eq!(dirs.first(), Some(&PathBuf::from("/usr/bin")));
        Ok(())
    }

    /// Re-runs the child test below in a process started like a Finder launch: `env -i` with a
    /// minimal `PATH` and a temporary `HOME` holding a fake `~/.cargo/bin/rustc`.
    #[test]
    fn doctor_and_setup_agree_under_a_minimal_path() -> TestResult {
        let home = fake_home("rustc")?;
        let status = std::process::Command::new(std::env::current_exe()?)
            .args([
                "--exact",
                "toolpath::tests::minimal_env_child",
                "--nocapture",
            ])
            .env_clear()
            .env("HOME", home.path())
            .env("PATH", "/usr/bin:/bin")
            .env("KERNBOOK_TOOLPATH_CHILD", "1")
            .status()?;
        assert!(status.success());
        Ok(())
    }

    #[tokio::test]
    async fn minimal_env_child() -> TestResult {
        let Some(home) = std::env::var_os("HOME")
            .filter(|_| std::env::var_os("KERNBOOK_TOOLPATH_CHILD").is_some())
        else {
            return Ok(());
        };
        let cargo_bin = PathBuf::from(home).join(".cargo/bin");
        assert_eq!(find_tool("rustc"), Some(cargo_bin.join("rustc")));
        assert!(find_tool("no-such-tool-xyz").is_none());

        let checks = crate::doctor::run_environment_checks(None).await;
        let rustc = checks
            .iter()
            .find(|c| c.id == "rustc")
            .ok_or("no rustc check")?;
        assert_eq!(rustc.title, "fake 1.0");

        let out = command("rustc").output().await?;
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "fake 1.0");

        // Setup resolves through the same lookup: rustc runs, rustup is absent.
        let mut events = Vec::new();
        let cancel = tokio::sync::Notify::new();
        let app_dir = tempfile::tempdir()?;
        crate::setup::run_steps(
            &["rust-src".into()],
            app_dir.path(),
            app_dir.path(),
            &cancel,
            |e| events.push(e),
        )
        .await?;
        assert!(events.iter().any(|e| matches!(
            e,
            crate::setup::SetupEvent::Output { text, .. } if text == "rustup not found"
        )));
        Ok(())
    }
}
