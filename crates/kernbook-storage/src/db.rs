use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tokio::sync::{mpsc, oneshot};

/// UI preferences kept in `app_settings`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    pub dark: bool,
    pub show_counters: bool,
    pub full_width: bool,
    pub reduce_motion: bool,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            dark: false,
            show_counters: true,
            full_width: false,
            reduce_motion: false,
        }
    }
}

type WriteJob = Box<dyn FnOnce(&mut Connection) + Send>;

#[derive(Clone)]
pub struct DbWriter {
    tx: mpsc::Sender<WriteJob>,
}

impl DbWriter {
    pub fn open(db_path: PathBuf) -> rusqlite::Result<Self> {
        let conn = Connection::open(db_path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        // The first `cell_output_cache` layout (keyed by `cell_hash`) was never written to: replace it.
        let old_cache: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('cell_output_cache') WHERE name = 'cell_hash'",
            [],
            |r| r.get(0),
        )?;
        if old_cache > 0 {
            conn.execute_batch("DROP TABLE cell_output_cache")?;
        }
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS trusted_workspaces (
                path TEXT PRIMARY KEY,
                trusted_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS cell_output_cache (
                notebook_path TEXT NOT NULL,
                cell_index INTEGER NOT NULL,
                source_hash TEXT NOT NULL,
                execution_count INTEGER,
                duration_ms INTEGER NOT NULL,
                status TEXT NOT NULL,
                events_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (notebook_path, cell_index)
            );
            CREATE TABLE IF NOT EXISTS recent_notebooks (
                path TEXT PRIMARY KEY,
                last_opened_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS secrets_meta (
                scope TEXT NOT NULL,
                key_name TEXT NOT NULL,
                masked_hint TEXT NOT NULL,
                last_used TEXT NOT NULL,
                PRIMARY KEY (scope, key_name)
            );",
        )?;

        let (tx, mut rx) = mpsc::channel::<WriteJob>(64);
        std::thread::Builder::new()
            .name("kernbook-sqlite-writer".into())
            .spawn(move || {
                let mut conn = conn;
                while let Some(job) = rx.blocking_recv() {
                    job(&mut conn);
                }
                let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
            })
            .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;

        Ok(Self { tx })
    }

    pub async fn write<R: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Connection) -> rusqlite::Result<R> + Send + 'static,
    ) -> Result<R, String> {
        let (resp_tx, resp_rx) = oneshot::channel();
        self.tx
            .send(Box::new(move |conn| {
                let _ = resp_tx.send(f(conn));
            }))
            .await
            .map_err(|_| "SQLite writer actor shut down".to_string())?;
        resp_rx
            .await
            .map_err(|_| "SQLite writer response dropped".to_string())?
            .map_err(|e| e.to_string())
    }

    pub async fn get_setting(&self, key: &str) -> Result<Option<String>, String> {
        let key = key.to_owned();
        self.write(move |conn| {
            conn.query_row(
                "SELECT value FROM app_settings WHERE key = ?1",
                [key],
                |r| r.get(0),
            )
            .optional()
        })
        .await
    }

    pub async fn set_setting(&self, key: &str, value: &str) -> Result<(), String> {
        let (key, value) = (key.to_owned(), value.to_owned());
        self.write(move |conn| {
            conn.execute(
                "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map(|_| ())
        })
        .await
    }

    /// The saved preferences; any not saved yet keep their default.
    pub async fn get_preferences(&self) -> Result<Preferences, String> {
        self.write(|conn| {
            let flag = |key: &str, default: bool| -> rusqlite::Result<bool> {
                let value: Option<String> = conn
                    .query_row(
                        "SELECT value FROM app_settings WHERE key = ?1",
                        [key],
                        |r| r.get(0),
                    )
                    .optional()?;
                Ok(value.map_or(default, |v| v == "true"))
            };
            let d = Preferences::default();
            Ok(Preferences {
                dark: flag("pref.dark", d.dark)?,
                show_counters: flag("pref.show_counters", d.show_counters)?,
                full_width: flag("pref.full_width", d.full_width)?,
                reduce_motion: flag("pref.reduce_motion", d.reduce_motion)?,
            })
        })
        .await
    }

    pub async fn set_preferences(&self, prefs: Preferences) -> Result<(), String> {
        self.write(move |conn| {
            let tx = conn.transaction()?;
            for (key, value) in [
                ("pref.dark", prefs.dark),
                ("pref.show_counters", prefs.show_counters),
                ("pref.full_width", prefs.full_width),
                ("pref.reduce_motion", prefs.reduce_motion),
            ] {
                tx.execute(
                    "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
                     ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    params![key, value.to_string()],
                )?;
            }
            tx.commit()
        })
        .await
    }

    /// Whether the user trusted the workspace folder `path` (a canonical path).
    pub async fn is_workspace_trusted(&self, path: &str) -> Result<bool, String> {
        let path = path.to_owned();
        self.write(move |conn| {
            conn.query_row(
                "SELECT 1 FROM trusted_workspaces WHERE path = ?1",
                [path],
                |_| Ok(()),
            )
            .optional()
            .map(|row| row.is_some())
        })
        .await
    }

    /// Records or revokes trust in the workspace folder `path` (a canonical path).
    pub async fn set_workspace_trusted(&self, path: &str, trusted: bool) -> Result<(), String> {
        let path = path.to_owned();
        self.write(move |conn| {
            if trusted {
                conn.execute(
                    "INSERT INTO trusted_workspaces (path, trusted_at)
                     VALUES (?1, CAST(strftime('%s', 'now') AS INTEGER))
                     ON CONFLICT(path) DO NOTHING",
                    [path],
                )
            } else {
                conn.execute("DELETE FROM trusted_workspaces WHERE path = ?1", [path])
            }
            .map(|_| ())
        })
        .await
    }

    pub async fn delete_setting(&self, key: &str) -> Result<(), String> {
        let key = key.to_owned();
        self.write(move |conn| {
            conn.execute("DELETE FROM app_settings WHERE key = ?1", [key])
                .map(|_| ())
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn settings_roundtrip_overwrite_and_delete() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = DbWriter::open(dir.path().join("t.db")).map_err(|e| e.to_string())?;
        assert_eq!(db.get_setting("k").await?, None);
        db.set_setting("k", "a").await?;
        db.set_setting("k", "b").await?;
        assert_eq!(db.get_setting("k").await?.as_deref(), Some("b"));
        db.delete_setting("k").await?;
        assert_eq!(db.get_setting("k").await?, None);
        Ok(())
    }

    #[tokio::test]
    async fn workspaces_are_untrusted_until_trusted_and_can_be_revoked() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = DbWriter::open(dir.path().join("t.db")).map_err(|e| e.to_string())?;
        assert!(!db.is_workspace_trusted("/a").await?);
        db.set_workspace_trusted("/a", true).await?;
        db.set_workspace_trusted("/a", true).await?;
        assert!(db.is_workspace_trusted("/a").await?);
        assert!(!db.is_workspace_trusted("/a/b").await?);
        db.set_workspace_trusted("/a", false).await?;
        assert!(!db.is_workspace_trusted("/a").await?);
        Ok(())
    }

    #[tokio::test]
    async fn preferences_default_then_persist_across_reopen() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let path = dir.path().join("t.db");
        let db = DbWriter::open(path.clone()).map_err(|e| e.to_string())?;
        assert_eq!(db.get_preferences().await?, Preferences::default());
        let saved = Preferences {
            dark: true,
            show_counters: false,
            full_width: true,
            reduce_motion: true,
        };
        db.set_preferences(saved).await?;
        drop(db);
        let reopened = DbWriter::open(path).map_err(|e| e.to_string())?;
        assert_eq!(reopened.get_preferences().await?, saved);
        Ok(())
    }
}
