use crate::cache::MAX_RECENTS;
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

/// A folder the user opened, newest first in the list, with its trust as of the read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecentWorkspace {
    /// The canonical path of the folder.
    pub path: String,
    pub last_opened_at: i64,
    pub trusted: bool,
}

/// `app_settings` key set once the user has gone through, or been counted past, the first-launch screen.
const ONBOARDING_KEY: &str = "onboarding_completed";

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
            CREATE TABLE IF NOT EXISTS recent_workspaces (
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
        crate::revisions::create_table(&conn)?;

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

    /// Every trusted workspace folder with the Unix time it was trusted, most recent first.
    pub async fn list_trusted_workspaces(&self) -> Result<Vec<(String, i64)>, String> {
        self.write(|conn| {
            let mut stmt = conn.prepare(
                "SELECT path, trusted_at FROM trusted_workspaces ORDER BY trusted_at DESC, path",
            )?;
            stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect()
        })
        .await
    }

    /// Puts the folder at `path` (a canonical path) first in the recent list, keeping the `MAX_RECENTS` latest.
    pub async fn add_recent_workspace(&self, path: &str, opened_at: i64) -> Result<(), String> {
        let path = path.to_owned();
        self.write(move |conn| {
            conn.execute(
                "INSERT INTO recent_workspaces (path, last_opened_at) VALUES (?1, ?2)
                 ON CONFLICT(path) DO UPDATE SET last_opened_at = excluded.last_opened_at",
                params![path, opened_at],
            )?;
            conn.execute(
                "DELETE FROM recent_workspaces WHERE path NOT IN
                   (SELECT path FROM recent_workspaces ORDER BY last_opened_at DESC LIMIT ?1)",
                [MAX_RECENTS],
            )
            .map(|_| ())
        })
        .await
    }

    /// Recent folders, latest first, each with its trust read at the same moment so it is never stale.
    /// A folder gone from the disk is dropped from the list for good.
    pub async fn list_recent_workspaces(&self) -> Result<Vec<RecentWorkspace>, String> {
        self.write(|conn| {
            let rows = conn
                .prepare(
                    "SELECT r.path, r.last_opened_at, t.path IS NOT NULL
                     FROM recent_workspaces r
                     LEFT JOIN trusted_workspaces t ON t.path = r.path
                     ORDER BY r.last_opened_at DESC",
                )?
                .query_map([], |row| {
                    Ok(RecentWorkspace {
                        path: row.get(0)?,
                        last_opened_at: row.get(1)?,
                        trusted: row.get(2)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let (kept, gone): (Vec<_>, Vec<_>) = rows
                .into_iter()
                .partition(|w| std::path::Path::new(&w.path).is_dir());
            for w in gone {
                conn.execute("DELETE FROM recent_workspaces WHERE path = ?1", [w.path])?;
            }
            Ok(kept)
        })
        .await
    }

    /// Whether `path` (a canonical path) is in the recent list: the only folders the host reopens on request.
    pub async fn is_recent_workspace(&self, path: &str) -> Result<bool, String> {
        let path = path.to_owned();
        self.write(move |conn| {
            conn.query_row(
                "SELECT 1 FROM recent_workspaces WHERE path = ?1",
                [path],
                |_| Ok(()),
            )
            .optional()
            .map(|row| row.is_some())
        })
        .await
    }

    pub async fn remove_recent_workspace(&self, path: &str) -> Result<(), String> {
        let path = path.to_owned();
        self.write(move |conn| {
            conn.execute("DELETE FROM recent_workspaces WHERE path = ?1", [path])
                .map(|_| ())
        })
        .await
    }

    /// Whether the first-launch screen is done with. An install that predates the flag counts as done as soon
    /// as it has a remembered folder or a recent notebook, so an update does not greet existing users again.
    pub async fn onboarding_completed(&self) -> Result<bool, String> {
        self.write(|conn| {
            conn.query_row(
                "SELECT EXISTS (SELECT 1 FROM app_settings WHERE key IN (?1, 'last_workspace_dir'))
                     OR EXISTS (SELECT 1 FROM recent_notebooks)",
                [ONBOARDING_KEY],
                |r| r.get(0),
            )
        })
        .await
    }

    pub async fn set_onboarding_completed(&self) -> Result<(), String> {
        self.set_setting(ONBOARDING_KEY, "1").await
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
    async fn trusted_workspaces_are_listed_and_revoked_one_by_one() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = DbWriter::open(dir.path().join("t.db")).map_err(|e| e.to_string())?;
        assert!(db.list_trusted_workspaces().await?.is_empty());
        db.set_workspace_trusted("/b", true).await?;
        db.set_workspace_trusted("/a", true).await?;
        let paths = |l: Vec<(String, i64)>| l.into_iter().map(|(p, _)| p).collect::<Vec<_>>();
        assert_eq!(paths(db.list_trusted_workspaces().await?), ["/a", "/b"]);
        db.set_workspace_trusted("/a", false).await?;
        assert_eq!(paths(db.list_trusted_workspaces().await?), ["/b"]);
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

    #[tokio::test]
    async fn recent_workspaces_are_listed_latest_first_with_live_trust() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = DbWriter::open(dir.path().join("t.db")).map_err(|e| e.to_string())?;
        let (a, b) = (dir.path().join("a"), dir.path().join("b"));
        for p in [&a, &b] {
            std::fs::create_dir(p).map_err(|e| e.to_string())?;
        }
        let (a, b) = (
            a.to_string_lossy().into_owned(),
            b.to_string_lossy().into_owned(),
        );
        db.add_recent_workspace(&a, 10).await?;
        db.add_recent_workspace(&b, 20).await?;
        db.set_workspace_trusted(&a, true).await?;
        let listed = db.list_recent_workspaces().await?;
        assert_eq!(
            listed
                .iter()
                .map(|w| (w.path.as_str(), w.trusted))
                .collect::<Vec<_>>(),
            [(b.as_str(), false), (a.as_str(), true)]
        );

        // Reopening moves a folder to the top; revoking trust shows at once.
        db.add_recent_workspace(&a, 30).await?;
        db.set_workspace_trusted(&a, false).await?;
        let listed = db.list_recent_workspaces().await?;
        assert_eq!(
            (listed[0].path.as_str(), listed[0].trusted),
            (a.as_str(), false)
        );

        assert!(db.is_recent_workspace(&a).await?);
        assert!(!db.is_recent_workspace("/not/listed").await?);
        db.remove_recent_workspace(&a).await?;
        assert!(!db.is_recent_workspace(&a).await?);
        Ok(())
    }

    #[tokio::test]
    async fn recent_workspaces_keep_the_latest_and_drop_deleted_folders() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = DbWriter::open(dir.path().join("t.db")).map_err(|e| e.to_string())?;
        for i in 0..=MAX_RECENTS {
            let folder = dir.path().join(format!("w{i}"));
            std::fs::create_dir(&folder).map_err(|e| e.to_string())?;
            db.add_recent_workspace(&folder.to_string_lossy(), i)
                .await?;
        }
        let listed = db.list_recent_workspaces().await?;
        assert_eq!(i64::try_from(listed.len()), Ok(MAX_RECENTS));
        assert!(listed[0].path.ends_with(&format!("w{MAX_RECENTS}")));

        std::fs::remove_dir(&listed[0].path).map_err(|e| e.to_string())?;
        assert_eq!(db.list_recent_workspaces().await?.len(), listed.len() - 1);
        assert!(!db.is_recent_workspace(&listed[0].path).await?);
        Ok(())
    }

    #[tokio::test]
    async fn onboarding_is_pending_on_a_fresh_profile_and_done_for_existing_ones()
    -> Result<(), String> {
        let open = |name: &str| -> Result<(tempfile::TempDir, DbWriter), String> {
            let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
            let db = DbWriter::open(dir.path().join(name)).map_err(|e| e.to_string())?;
            Ok((dir, db))
        };

        let (_dir, fresh) = open("fresh.db")?;
        assert!(!fresh.onboarding_completed().await?);
        fresh.set_onboarding_completed().await?;
        assert!(fresh.onboarding_completed().await?);

        // Installs from before the flag: a remembered folder or a recent notebook is enough.
        let (_dir, with_folder) = open("folder.db")?;
        with_folder.set_setting("last_workspace_dir", "/x").await?;
        assert!(with_folder.onboarding_completed().await?);

        let (_dir, with_recent) = open("recent.db")?;
        with_recent.add_recent_notebook("/x/a.md", 1).await?;
        assert!(with_recent.onboarding_completed().await?);
        Ok(())
    }
}
