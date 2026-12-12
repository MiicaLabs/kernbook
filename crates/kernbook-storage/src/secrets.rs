use crate::db::DbWriter;
use keyring::Entry;
use rusqlite::params;
use std::collections::BTreeMap;

const SERVICE_PREFIX: &str = "dev.kernbook.secrets";

pub fn set_secret(scope: &str, key: &str, value: &str) -> Result<(), String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(|e| e.to_string())?;
    entry.set_password(value).map_err(|e| e.to_string())
}

pub fn delete_secret(scope: &str, key: &str) -> Result<(), String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(|e| e.to_string())?;
    entry.delete_credential().map_err(|e| e.to_string())
}

pub fn get_secret_for_runtime(scope: &str, key: &str) -> Result<String, String> {
    let service = format!("{SERVICE_PREFIX}.{scope}");
    let entry = Entry::new(&service, key).map_err(|e| e.to_string())?;
    entry.get_password().map_err(|e| e.to_string())
}

/// A secret chosen for a kernel's environment. No `Debug`: the value must never reach a log.
pub struct KernelSecret {
    pub scope: String,
    pub key: String,
    pub value: String,
}

/// The secrets to export as environment variables of a kernel. A `Workspace` secret overrides a
/// `Global` one of the same name. Restricted Mode (`trusted == false`) reads nothing from the Keychain.
/// A key the Keychain cannot return, or that is not a valid variable name, is left out.
pub fn kernel_secrets(
    trusted: bool,
    index: &[(String, String)],
    fetch: impl Fn(&str, &str) -> Result<String, String>,
) -> Vec<KernelSecret> {
    if !trusted {
        return Vec::new();
    }
    let mut by_name: BTreeMap<&str, KernelSecret> = BTreeMap::new();
    // Global first, so a Workspace entry replaces it.
    for scope in ["Global", "Workspace"] {
        for (_, key) in index.iter().filter(|(s, _)| s == scope) {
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
                        key: key.clone(),
                        value,
                    },
                );
            }
        }
    }
    by_name.into_values().collect()
}

impl DbWriter {
    /// `(scope, key)` of every stored secret.
    pub async fn secret_index(&self) -> Result<Vec<(String, String)>, String> {
        self.write(|conn| {
            conn.prepare("SELECT scope, key_name FROM secrets_meta")?
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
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

    fn index(entries: &[(&str, &str)]) -> Vec<(String, String)> {
        entries
            .iter()
            .map(|(s, k)| ((*s).to_string(), (*k).to_string()))
            .collect()
    }

    fn fake_keychain(scope: &str, key: &str) -> Result<String, String> {
        Ok(format!("{scope}:{key}"))
    }

    #[test]
    fn workspace_overrides_global_and_other_names_are_kept() {
        let idx = index(&[
            ("Workspace", "TOKEN"),
            ("Global", "TOKEN"),
            ("Global", "REGION"),
        ]);
        let got: Vec<_> = kernel_secrets(true, &idx, fake_keychain)
            .into_iter()
            .map(|s| (s.scope, s.key, s.value))
            .collect();
        assert_eq!(
            got,
            [
                ("Global".into(), "REGION".into(), "Global:REGION".into()),
                ("Workspace".into(), "TOKEN".into(), "Workspace:TOKEN".into()),
            ]
        );
    }

    #[test]
    fn restricted_mode_never_touches_the_keychain() {
        let reads = Cell::new(0);
        let got = kernel_secrets(
            false,
            &index(&[("Global", "A"), ("Workspace", "B")]),
            |s, k| {
                reads.set(reads.get() + 1);
                fake_keychain(s, k)
            },
        );
        assert!(got.is_empty());
        assert_eq!(reads.get(), 0);
    }

    #[test]
    fn unreadable_or_invalid_entries_are_skipped() {
        let idx = index(&[("Global", "OK"), ("Global", "BAD=NAME"), ("Global", "GONE")]);
        let got = kernel_secrets(true, &idx, |s, k| {
            if k == "GONE" {
                Err("not found".into())
            } else {
                fake_keychain(s, k)
            }
        });
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].key, "OK");
    }

    #[tokio::test]
    async fn marking_a_secret_used_sets_last_used_for_that_secret_only() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = DbWriter::open(dir.path().join("t.db")).map_err(|e| e.to_string())?;
        db.write(|conn| {
            conn.execute_batch(
                "INSERT INTO secrets_meta VALUES ('Global','A','••••','');
                 INSERT INTO secrets_meta VALUES ('Workspace','A','••••','');",
            )
        })
        .await?;
        assert_eq!(db.secret_index().await?.len(), 2);

        db.mark_secrets_used(vec![("Workspace".into(), "A".into())], 1_700_000_000)
            .await?;
        let rows: Vec<(String, String)> = db
            .write(|conn| {
                conn.prepare("SELECT scope, last_used FROM secrets_meta ORDER BY scope")?
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                    .collect()
            })
            .await?;
        assert_eq!(
            rows,
            [
                ("Global".into(), String::new()),
                ("Workspace".into(), "1700000000".into())
            ]
        );
        Ok(())
    }
}
