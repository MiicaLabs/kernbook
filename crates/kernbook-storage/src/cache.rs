//! The last run output of each notebook cell, and the recently opened notebooks.
//! Both live in SQLite only: the `.md` files are never written.

use crate::db::DbWriter;
use rusqlite::params;
use serde::Serialize;
use std::path::Path;

/// Largest `events_json` kept for one cell; a bigger dump is not cached.
pub const MAX_OUTPUT_BYTES: usize = 512 * 1024;
/// Notebooks kept in the recent list.
pub const MAX_RECENTS: i64 = 10;

/// FNV-1a over `source`: tells whether a cell's code changed since its output was cached.
/// Trailing whitespace is ignored, as saving and reopening a notebook can change it.
pub fn source_hash(source: &str) -> String {
    let hash = source
        .trim_end()
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
            (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
        });
    format!("{hash:016x}")
}

/// A cell's cached run. `events_json` is opaque here: the caller serializes the run's events.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CachedOutput {
    /// Position of the cell in the notebook.
    pub cell_index: i64,
    pub source_hash: String,
    pub execution_count: Option<i64>,
    pub duration_ms: i64,
    /// `ok` or `error`.
    pub status: String,
    pub events_json: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RecentNotebook {
    pub path: String,
    pub last_opened_at: i64,
}

impl DbWriter {
    /// Caches `output` for the notebook at `notebook` (a canonical path), replacing the cell's previous run.
    /// An output over `MAX_OUTPUT_BYTES` is not kept, and neither is the run it would replace: returns false then.
    pub async fn put_cell_output(
        &self,
        notebook: &str,
        output: CachedOutput,
    ) -> Result<bool, String> {
        let notebook = notebook.to_owned();
        self.write(move |conn| {
            if output.events_json.len() > MAX_OUTPUT_BYTES {
                conn.execute(
                    "DELETE FROM cell_output_cache WHERE notebook_path = ?1 AND cell_index = ?2",
                    params![notebook, output.cell_index],
                )?;
                return Ok(false);
            }
            conn.execute(
                "INSERT INTO cell_output_cache
                   (notebook_path, cell_index, source_hash, execution_count, duration_ms, status, events_json, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, CAST(strftime('%s', 'now') AS INTEGER))
                 ON CONFLICT(notebook_path, cell_index) DO UPDATE SET
                   source_hash = excluded.source_hash,
                   execution_count = excluded.execution_count,
                   duration_ms = excluded.duration_ms,
                   status = excluded.status,
                   events_json = excluded.events_json,
                   updated_at = excluded.updated_at",
                params![
                    notebook,
                    output.cell_index,
                    output.source_hash,
                    output.execution_count,
                    output.duration_ms,
                    output.status,
                    output.events_json
                ],
            )?;
            Ok(true)
        })
        .await
    }

    /// Every cached cell run of the notebook, by cell position.
    pub async fn notebook_outputs(&self, notebook: &str) -> Result<Vec<CachedOutput>, String> {
        let notebook = notebook.to_owned();
        self.write(move |conn| {
            let mut stmt = conn.prepare(
                "SELECT cell_index, source_hash, execution_count, duration_ms, status, events_json
                 FROM cell_output_cache WHERE notebook_path = ?1 ORDER BY cell_index",
            )?;
            stmt.query_map([notebook], |row| {
                Ok(CachedOutput {
                    cell_index: row.get(0)?,
                    source_hash: row.get(1)?,
                    execution_count: row.get(2)?,
                    duration_ms: row.get(3)?,
                    status: row.get(4)?,
                    events_json: row.get(5)?,
                })
            })?
            .collect()
        })
        .await
    }

    pub async fn clear_cell_output(&self, notebook: &str, cell_index: i64) -> Result<(), String> {
        let notebook = notebook.to_owned();
        self.write(move |conn| {
            conn.execute(
                "DELETE FROM cell_output_cache WHERE notebook_path = ?1 AND cell_index = ?2",
                params![notebook, cell_index],
            )
            .map(|_| ())
        })
        .await
    }

    pub async fn clear_notebook_outputs(&self, notebook: &str) -> Result<(), String> {
        let notebook = notebook.to_owned();
        self.write(move |conn| {
            conn.execute(
                "DELETE FROM cell_output_cache WHERE notebook_path = ?1",
                [notebook],
            )
            .map(|_| ())
        })
        .await
    }

    /// Puts the notebook at `path` (a canonical path) first in the recent list, keeping the `MAX_RECENTS` latest.
    pub async fn add_recent_notebook(&self, path: &str, opened_at: i64) -> Result<(), String> {
        let path = path.to_owned();
        self.write(move |conn| {
            conn.execute(
                "INSERT INTO recent_notebooks (path, last_opened_at) VALUES (?1, ?2)
                 ON CONFLICT(path) DO UPDATE SET last_opened_at = excluded.last_opened_at",
                params![path, opened_at],
            )?;
            conn.execute(
                "DELETE FROM recent_notebooks WHERE path NOT IN
                   (SELECT path FROM recent_notebooks ORDER BY last_opened_at DESC LIMIT ?1)",
                [MAX_RECENTS],
            )
            .map(|_| ())
        })
        .await
    }

    /// Recent notebooks, latest first. A file gone from the disk is dropped from the list for good.
    pub async fn list_recent_notebooks(&self) -> Result<Vec<RecentNotebook>, String> {
        self.write(|conn| {
            let rows = conn
                .prepare("SELECT path, last_opened_at FROM recent_notebooks ORDER BY last_opened_at DESC")?
                .query_map([], |row| {
                    Ok(RecentNotebook {
                        path: row.get(0)?,
                        last_opened_at: row.get(1)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let (kept, gone): (Vec<_>, Vec<_>) = rows
                .into_iter()
                .partition(|recent| Path::new(&recent.path).is_file());
            for recent in gone {
                conn.execute("DELETE FROM recent_notebooks WHERE path = ?1", [recent.path])?;
            }
            Ok(kept)
        })
        .await
    }

    pub async fn remove_recent_notebook(&self, path: &str) -> Result<(), String> {
        let path = path.to_owned();
        self.write(move |conn| {
            conn.execute("DELETE FROM recent_notebooks WHERE path = ?1", [path])
                .map(|_| ())
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(dir: &tempfile::TempDir) -> Result<DbWriter, String> {
        DbWriter::open(dir.path().join("t.db")).map_err(|e| e.to_string())
    }

    fn output(cell_index: i64, source: &str, events_json: &str) -> CachedOutput {
        CachedOutput {
            cell_index,
            source_hash: source_hash(source),
            execution_count: Some(3),
            duration_ms: 12,
            status: "ok".into(),
            events_json: events_json.into(),
        }
    }

    const TEXT_AND_TABLE: &str = r#"[
        {"type":"stream","stream":"stdout","text":"hello\n"},
        {"type":"table","columns":["region","orders"],"rows":[["EMEA","1204"],["APAC","NULL"]],"total_rows":2,"truncated":false}
    ]"#;

    #[tokio::test]
    async fn output_roundtrips_and_a_new_run_replaces_it() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        let first = output(1, "select 1", TEXT_AND_TABLE);
        assert!(db.put_cell_output("/n.md", first.clone()).await?);
        assert_eq!(db.notebook_outputs("/n.md").await?, vec![first.clone()]);
        assert!(db.notebook_outputs("/other.md").await?.is_empty());

        // The edited code hashes differently, so the caller can tell the cached run is stale.
        assert_eq!(first.source_hash, source_hash("select 1\n"));
        let edited = output(1, "select 2", "[]");
        assert_ne!(first.source_hash, edited.source_hash);
        db.put_cell_output("/n.md", edited.clone()).await?;
        assert_eq!(db.notebook_outputs("/n.md").await?, vec![edited]);
        Ok(())
    }

    #[tokio::test]
    async fn an_oversized_output_is_not_kept_and_drops_the_run_it_replaces() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        db.put_cell_output("/n.md", output(0, "a", "[]")).await?;
        let big = "x".repeat(MAX_OUTPUT_BYTES + 1);
        assert!(!db.put_cell_output("/n.md", output(0, "a", &big)).await?);
        assert!(db.notebook_outputs("/n.md").await?.is_empty());
        Ok(())
    }

    #[tokio::test]
    async fn clearing_removes_one_cell_or_the_whole_notebook() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        for i in 0..3 {
            db.put_cell_output("/n.md", output(i, "a", "[]")).await?;
        }
        db.put_cell_output("/other.md", output(0, "a", "[]"))
            .await?;
        db.clear_cell_output("/n.md", 1).await?;
        let left: Vec<_> = db
            .notebook_outputs("/n.md")
            .await?
            .iter()
            .map(|o| o.cell_index)
            .collect();
        assert_eq!(left, [0, 2]);
        db.clear_notebook_outputs("/n.md").await?;
        assert!(db.notebook_outputs("/n.md").await?.is_empty());
        assert_eq!(db.notebook_outputs("/other.md").await?.len(), 1);
        Ok(())
    }

    #[tokio::test]
    async fn recents_are_latest_first_capped_filtered_and_removable() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        let file = |name: &str| -> Result<String, String> {
            let path = dir.path().join(name);
            std::fs::write(&path, "").map_err(|e| e.to_string())?;
            Ok(path.to_string_lossy().into_owned())
        };

        let (a, b) = (file("a.md")?, file("b.md")?);
        db.add_recent_notebook(&a, 1).await?;
        db.add_recent_notebook(&b, 2).await?;
        db.add_recent_notebook(&a, 3).await?;
        let paths =
            |list: Vec<RecentNotebook>| list.into_iter().map(|r| r.path).collect::<Vec<_>>();
        assert_eq!(
            paths(db.list_recent_notebooks().await?),
            [a.clone(), b.clone()]
        );

        // A deleted file leaves the list.
        std::fs::remove_file(&b).map_err(|e| e.to_string())?;
        assert_eq!(
            paths(db.list_recent_notebooks().await?),
            std::slice::from_ref(&a)
        );

        db.remove_recent_notebook(&a).await?;
        assert!(db.list_recent_notebooks().await?.is_empty());

        // Only the latest MAX_RECENTS stay.
        for i in 0..=MAX_RECENTS {
            db.add_recent_notebook(&file(&format!("n{i}.md"))?, i)
                .await?;
        }
        let list = db.list_recent_notebooks().await?;
        assert_eq!(i64::try_from(list.len()), Ok(MAX_RECENTS));
        assert!(list[0].path.ends_with(&format!("n{MAX_RECENTS}.md")));
        assert!(list.iter().all(|r| !r.path.ends_with("n0.md")));
        Ok(())
    }
}
