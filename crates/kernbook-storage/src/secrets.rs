use crate::db::DbWriter;
use keyring::Entry;
use rusqlite::params;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::Path;
use zeroize::Zeroizing;

const SERVICE_PREFIX: &str = "dev.kernbook.secrets";

/// Storage scope of the secrets shared by every workspace.
pub const GLOBAL: &str = "Global";

/// Storage scope of the `Workspace` secrets of the folder `dir` (a canonical path):
/// `workspace:` and 16 hex digits of the path's SHA-256.
pub fn workspace_scope(dir: &Path) -> String {
    let digest = Sha256::digest(dir.as_os_str().as_encoded_bytes());
    let hex: String = digest.iter().take(8).map(|b| format!("{b:02x}")).collect();
    format!("workspace:{hex}")
}

/// Secrets reach kernels as environment variables, so a name must be a valid identifier.
pub fn validate_secret_name(name: &str) -> Result<(), String> {
    let mut chars = name.chars();
    let valid = chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_');
    if valid {
        Ok(())
    } else {
        Err(format!(
            "Invalid secret name \"{name}\": use letters, digits and underscores only, not starting with a digit (e.g. API_KEY)"
        ))
    }
}

/// Prefix of the error text when no secret store can be reached, so callers can recognise it.
pub const STORE_UNAVAILABLE_PREFIX: &str = "secret_service_unavailable";

/// Why a secret operation failed.
#[derive(Debug, PartialEq, Eq)]
pub enum SecretError {
    /// No Secret Service provider (GNOME Keyring, KWallet) answers on the session bus. Nothing is
    /// ever written anywhere else instead.
    StoreUnavailable(String),
    Other(String),
}

impl std::fmt::Display for SecretError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::StoreUnavailable(detail) => write!(
                f,
                "{STORE_UNAVAILABLE_PREFIX}: no secret store is reachable ({detail}). Start GNOME Keyring or KWallet in this session; secrets are never kept in plain text."
            ),
            Self::Other(detail) => f.write_str(detail),
        }
    }
}

/// On Linux a store that cannot be reached or opened means the Secret Service is absent. Elsewhere
/// the OS keychain always exists, so the same errors stay plain failures.
fn secret_error(err: keyring::Error, linux: bool) -> SecretError {
    match err {
        keyring::Error::PlatformFailure(e) | keyring::Error::NoStorageAccess(e) if linux => {
            SecretError::StoreUnavailable(e.to_string())
        }
        other => SecretError::Other(other.to_string()),
    }
}

fn describe(err: keyring::Error) -> String {
    secret_error(err, cfg!(target_os = "linux")).to_string()
}

pub fn set_secret(scope: &str, key: &str, value: &str) -> Result<(), String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(describe)?;
    entry.set_password(value).map_err(describe)
}

pub fn delete_secret(scope: &str, key: &str) -> Result<(), String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(describe)?;
    entry.delete_credential().map_err(describe)
}

/// The value is wiped from memory when the result is dropped.
pub fn get_secret_for_runtime(scope: &str, key: &str) -> Result<Zeroizing<String>, String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(describe)?;
    entry.get_password().map(Zeroizing::new).map_err(describe)
}

/// The non-sensitive index entry of a stored secret.
pub struct SecretRow {
    /// `GLOBAL` or a `workspace_scope`.
    pub scope: String,
    pub key: String,
    pub masked_hint: String,
    /// Unix seconds of the last kernel start that received it.
    pub last_used: Option<i64>,
}

/// A secret chosen for a kernel's environment. No `Debug`: the value must never reach a log.
pub struct KernelSecret {
    pub scope: String,
    pub key: String,
    pub value: Zeroizing<String>,
}

/// The secrets to export as environment variables of a kernel, among the `rows` visible to the
/// open folder: `Global` ones, overridden by the folder's own. Restricted Mode (`trusted == false`)
/// reads nothing from the Keychain. A key the Keychain cannot return, or that is not a valid
/// variable name, is left out.
pub fn kernel_secrets(
    trusted: bool,
    workspace: Option<&str>,
    rows: &[SecretRow],
    fetch: impl Fn(&str, &str) -> Result<Zeroizing<String>, String>,
) -> Vec<KernelSecret> {
    if !trusted {
        return Vec::new();
    }
    let mut by_name: BTreeMap<&str, KernelSecret> = BTreeMap::new();
    // Global first, so an entry of the folder replaces it.
    for scope in [Some(GLOBAL), workspace].into_iter().flatten() {
        for row in rows.iter().filter(|r| r.scope == scope) {
            let key = row.key.as_str();
            if key.is_empty() || key.contains(['=', '\0']) {
                continue;
            }
            if let Ok(value) = fetch(scope, key)
                && !value.contains('\0')
            {
                by_name.insert(
                    key,
                    KernelSecret {
                        scope: scope.into(),
                        key: key.into(),
                        value,
                    },
                );
            }
        }
    }
    by_name.into_values().collect()
}

/// The value of every one of `rows` (the secrets visible to the open folder), to look for in a run's
/// output. All or nothing: if the Keychain cannot return one of them, or `trusted` is false, it is an
/// error, since a partial list would let that secret's value into the cache.
pub fn active_secret_values(
    trusted: bool,
    rows: &[SecretRow],
    fetch: impl Fn(&str, &str) -> Result<Zeroizing<String>, String>,
) -> Result<Vec<Zeroizing<String>>, String> {
    if !trusted {
        return Err("workspace is in Restricted Mode".into());
    }
    rows.iter()
        .map(|row| {
            fetch(&row.scope, &row.key)
                .map_err(|e| format!("could not read the secret {}: {e}", row.key))
        })
        .collect()
}

impl DbWriter {
    /// The secrets visible to a folder: every `Global` one, and those of `workspace` (its `workspace_scope`).
    pub async fn secret_rows(&self, workspace: Option<&str>) -> Result<Vec<SecretRow>, String> {
        let workspace = workspace.map(str::to_owned);
        self.write(move |conn| {
            conn.prepare(
                "SELECT scope, key_name, masked_hint, last_used FROM secrets_meta
                 WHERE scope = ?1 OR scope = ?2 ORDER BY key_name ASC",
            )?
            .query_map(params![GLOBAL, workspace], |row| {
                Ok(SecretRow {
                    scope: row.get(0)?,
                    key: row.get(1)?,
                    masked_hint: row.get(2)?,
                    last_used: row.get::<_, String>(3)?.parse().ok(),
                })
            })?
            .collect()
        })
        .await
    }

    /// Records `used_at` (Unix seconds) as the last use of each `(scope, key)`.
    pub async fn mark_secrets_used(
        &self,
        ids: Vec<(String, String)>,
        used_at: i64,
    ) -> Result<(), String> {
        self.write(move |conn| {
            let mut stmt = conn.prepare(
                "UPDATE secrets_meta SET last_used = ?1 WHERE scope = ?2 AND key_name = ?3",
            )?;
            for (scope, key) in ids {
                stmt.execute(params![used_at.to_string(), scope, key])?;
            }
            Ok(())
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn secret_names_must_be_env_identifiers() {
        for ok in ["API_KEY", "_x", "a1", "Token"] {
            assert!(validate_secret_name(ok).is_ok(), "{ok}");
        }
        for bad in ["", "bad name", "1ABC", "A-B", "A.B", "é"] {
            assert!(validate_secret_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_missing_secret_service_is_a_typed_error_on_linux_only() {
        let down = || keyring::Error::PlatformFailure("no bus".into());
        let linux = secret_error(down(), true);
        assert!(matches!(linux, SecretError::StoreUnavailable(_)));
        assert!(linux.to_string().starts_with(STORE_UNAVAILABLE_PREFIX));
        assert!(matches!(
            secret_error(keyring::Error::NoStorageAccess("locked".into()), true),
            SecretError::StoreUnavailable(_)
        ));
        assert!(matches!(secret_error(down(), false), SecretError::Other(_)));
        assert!(matches!(
            secret_error(keyring::Error::NoEntry, true),
            SecretError::Other(_)
        ));
    }

    fn row(scope: &str, key: &str) -> SecretRow {
        SecretRow {
            scope: scope.into(),
            key: key.into(),
            masked_hint: "••••".into(),
            last_used: None,
        }
    }

    fn fake_keychain(scope: &str, key: &str) -> Result<Zeroizing<String>, String> {
        Ok(Zeroizing::new(format!("{scope}:{key}")))
    }

    fn pairs(secrets: Vec<KernelSecret>) -> Vec<(String, String)> {
        secrets
            .into_iter()
            .map(|s| (s.key, s.value.to_string()))
            .collect()
    }

    fn open(dir: &tempfile::TempDir) -> Result<DbWriter, String> {
        DbWriter::open(dir.path().join("t.db")).map_err(|e| e.to_string())
    }

    #[test]
    fn workspace_scope_is_stable_and_differs_per_folder() {
        let a = workspace_scope(Path::new("/tmp/ws-a"));
        assert_eq!(a, workspace_scope(Path::new("/tmp/ws-a")));
        assert_ne!(a, workspace_scope(Path::new("/tmp/ws-b")));
        assert_eq!(a.len(), "workspace:".len() + 16);
    }

    #[test]
    fn folder_secrets_override_global_and_other_names_are_kept() {
        let rows = [
            row("w", "TOKEN"),
            row(GLOBAL, "TOKEN"),
            row(GLOBAL, "REGION"),
        ];
        let got = pairs(kernel_secrets(true, Some("w"), &rows, fake_keychain));
        assert_eq!(
            got,
            [
                ("REGION".into(), "Global:REGION".into()),
                ("TOKEN".into(), "w:TOKEN".into()),
            ]
        );
    }

    #[test]
    fn restricted_mode_never_touches_the_keychain() {
        let reads = Cell::new(0);
        let rows = [row(GLOBAL, "A"), row("w", "B")];
        let got = kernel_secrets(false, Some("w"), &rows, |s, k| {
            reads.set(reads.get() + 1);
            fake_keychain(s, k)
        });
        assert!(got.is_empty());
        assert_eq!(reads.get(), 0);
    }

    #[test]
    fn unreadable_or_invalid_entries_are_skipped() {
        let rows = [
            row(GLOBAL, "OK"),
            row(GLOBAL, "BAD=NAME"),
            row(GLOBAL, "GONE"),
        ];
        let got = kernel_secrets(true, None, &rows, |s, k| {
            if k == "GONE" {
                Err("not found".into())
            } else {
                fake_keychain(s, k)
            }
        });
        assert_eq!(pairs(got), [("OK".into(), "Global:OK".into())]);
    }

    #[test]
    fn one_unreadable_secret_fails_the_whole_list() {
        let rows = [row(GLOBAL, "OK"), row(GLOBAL, "GONE"), row("w", "BAD=NAME")];
        let fetch = |s: &str, k: &str| {
            if k == "GONE" {
                Err("not found".into())
            } else {
                fake_keychain(s, k)
            }
        };
        assert!(active_secret_values(true, &rows, fetch).is_err());
        // Even an entry kernel_secrets would skip counts: its value could still reach an output.
        let readable = [row(GLOBAL, "OK"), row("w", "BAD=NAME")];
        assert_eq!(
            active_secret_values(true, &readable, fetch).map(|v| v.len()),
            Ok(2)
        );
        assert!(active_secret_values(false, &rows[..1], fake_keychain).is_err());
    }

    #[tokio::test]
    async fn a_folder_secret_is_neither_listed_nor_injected_in_another_folder() -> Result<(), String>
    {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        let (a, b) = (
            workspace_scope(Path::new("/tmp/ws-a")),
            workspace_scope(Path::new("/tmp/ws-b")),
        );
        let (a2, b2) = (a.clone(), b.clone());
        db.write(move |conn| {
            for (scope, key) in [
                (GLOBAL, "TOKEN"),
                (GLOBAL, "REGION"),
                (a2.as_str(), "TOKEN"),
                (b2.as_str(), "ONLY_B"),
            ] {
                conn.execute(
                    "INSERT INTO secrets_meta VALUES (?1, ?2, '••••', '')",
                    params![scope, key],
                )?;
            }
            Ok(())
        })
        .await?;

        let keys = |rows: &[SecretRow]| -> Vec<(String, String)> {
            rows.iter()
                .map(|r| (r.scope.clone(), r.key.clone()))
                .collect()
        };
        let in_a = db.secret_rows(Some(&a)).await?;
        let in_b = db.secret_rows(Some(&b)).await?;
        let none = db.secret_rows(None).await?;
        assert!(keys(&in_a).contains(&(a.clone(), "TOKEN".into())));
        assert!(!keys(&in_a).iter().any(|(_, k)| k == "ONLY_B"));
        assert!(keys(&in_b).contains(&(b.clone(), "ONLY_B".into())));
        assert!(!keys(&in_b).contains(&(a.clone(), "TOKEN".into())));
        assert!(keys(&none).iter().all(|(s, _)| s == GLOBAL));

        // Global stays shared, and the folder's own TOKEN overrides it only in that folder.
        let env = |scope: &str, rows: &[SecretRow]| {
            pairs(kernel_secrets(true, Some(scope), rows, fake_keychain))
        };
        assert_eq!(
            env(&a, &in_a),
            [
                ("REGION".into(), "Global:REGION".into()),
                ("TOKEN".into(), format!("{a}:TOKEN")),
            ]
        );
        assert_eq!(
            env(&b, &in_b),
            [
                ("ONLY_B".into(), format!("{b}:ONLY_B")),
                ("REGION".into(), "Global:REGION".into()),
                ("TOKEN".into(), "Global:TOKEN".into()),
            ]
        );
        Ok(())
    }

    #[tokio::test]
    async fn marking_a_secret_used_sets_last_used_for_that_secret_only() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        db.write(|conn| {
            conn.execute_batch(
                "INSERT INTO secrets_meta VALUES ('Global','A','••••','');
                 INSERT INTO secrets_meta VALUES ('workspace:x','A','••••','');",
            )
        })
        .await?;

        db.mark_secrets_used(vec![("workspace:x".into(), "A".into())], 1_700_000_000)
            .await?;
        let rows = db.secret_rows(Some("workspace:x")).await?;
        let used: Vec<_> = rows
            .iter()
            .map(|r| (r.scope.as_str(), r.last_used))
            .collect();
        assert_eq!(
            used,
            [("Global", None), ("workspace:x", Some(1_700_000_000))]
        );
        Ok(())
    }
}
