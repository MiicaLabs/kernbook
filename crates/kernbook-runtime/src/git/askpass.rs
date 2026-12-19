//! The `GIT_ASKPASS` helper that hands a token to Git. The script is static: it holds no secret and reads the
//! credentials from the environment of the Git process it serves.

use std::fs::{DirBuilder, OpenOptions};
use std::io::Write;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

/// Username Git is told for a token (GitHub accepts any non-empty name with a token).
pub const TOKEN_USERNAME: &str = "x-access-token";

/// Answers only the prompts of `https://github.com`; a prompt for any other host (a submodule, a redirect)
/// gets no answer, so the token never leaves for it. The password prompts are matched whole, as Git prints
/// them (`<what> for '<url>': `): a username ending in `@github.com'` cannot make another host look like GitHub.
const SCRIPT: &str = "#!/bin/sh\n\
case \"$1\" in\n\
  \"Username for 'https://github.com': \") printf '%s\\n' \"$KERNBOOK_GIT_USERNAME\" ;;\n\
  \"Password for 'https://github.com': \"|\"Password for 'https://x-access-token@github.com': \") printf '%s\\n' \"$KERNBOOK_GIT_TOKEN\" ;;\n\
esac\n";

/// A private directory (0700) holding the executable helper (0700); both are deleted on drop.
pub struct AskpassDir {
    dir: PathBuf,
    script: PathBuf,
}

impl AskpassDir {
    pub fn create() -> std::io::Result<Self> {
        let dir = std::env::temp_dir().join(format!("kernbook-askpass-{}", uuid::Uuid::new_v4()));
        DirBuilder::new().mode(0o700).create(&dir)?;
        // Built before the script exists, so a failed write still removes the directory.
        let this = Self {
            script: dir.join("askpass.sh"),
            dir,
        };
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o700)
            .open(&this.script)?;
        file.write_all(SCRIPT.as_bytes())?;
        file.sync_all()?;
        // Close the writable handle before Git executes the file (ETXTBSY otherwise).
        drop(file);
        Ok(this)
    }

    pub fn script(&self) -> &Path {
        &self.script
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }
}

impl Drop for AskpassDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    type TestResult = Result<(), Box<dyn std::error::Error>>;

    #[test]
    fn private_secret_free_and_removed_on_drop() -> TestResult {
        let askpass = AskpassDir::create()?;
        let (dir, script) = (askpass.dir().to_path_buf(), askpass.script().to_path_buf());
        assert_eq!(std::fs::metadata(&dir)?.permissions().mode() & 0o777, 0o700);
        assert_eq!(
            std::fs::metadata(&script)?.permissions().mode() & 0o777,
            0o700
        );
        let body = std::fs::read_to_string(&script)?;
        assert!(body.contains("$KERNBOOK_GIT_TOKEN") && !body.contains("tok123"));
        drop(askpass);
        assert!(!dir.exists());
        Ok(())
    }

    #[test]
    fn script_answers_by_prompt() -> TestResult {
        let askpass = AskpassDir::create()?;
        let ask = |prompt: &str| -> std::io::Result<String> {
            let out = std::process::Command::new(askpass.script())
                .arg(prompt)
                .env("KERNBOOK_GIT_USERNAME", "x-access-token")
                .env("KERNBOOK_GIT_TOKEN", "tok123")
                .output()?;
            Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned())
        };
        assert_eq!(
            ask("Username for 'https://github.com': ")?,
            "x-access-token"
        );
        assert_eq!(
            ask("Password for 'https://x-access-token@github.com': ")?,
            "tok123"
        );
        assert_eq!(ask("something else")?, "");
        // A submodule or redirect on another host gets nothing.
        assert_eq!(ask("Username for 'https://evil.com': ")?, "");
        assert_eq!(ask("Password for 'https://x@evil.com': ")?, "");
        assert_eq!(ask("Password for 'https://github.com.evil.org': ")?, "");
        // A crafted username that ends like a GitHub prompt does not unlock the token for its real host.
        assert_eq!(
            ask("Password for 'https://x-access-token@github.com'@evil.com': ")?,
            ""
        );
        assert_eq!(ask("Password for 'https://a@github.com'@evil.com': ")?, "");
        Ok(())
    }
}
