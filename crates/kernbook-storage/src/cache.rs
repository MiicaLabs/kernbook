//! The last run output of each notebook cell, and the recently opened notebooks.
//! Both live in SQLite only: the `.md` files are never written.

use crate::db::DbWriter;
use crate::variants::variants;
use rusqlite::params;
use serde::Serialize;
use std::path::Path;

/// Largest `events_json` kept for one cell; a bigger dump is not cached.
pub const MAX_OUTPUT_BYTES: usize = 512 * 1024;
/// Notebooks kept in the recent list.
pub const MAX_RECENTS: i64 = 10;

/// Secrets shorter than this are not looked for in outputs: they would match ordinary text.
pub const MIN_SECRET_LEN: usize = 4;

/// Whether a run's serialized events contain one of `secrets` or an encoded form of it (see `variants`),
/// which then must not be cached.
/// Stream chunks (`text`) are also joined on their own, so a value split across chunks is still found.
/// Events that do not parse count as a leak.
pub fn leaks_secret<'a>(events_json: &str, secrets: impl IntoIterator<Item = &'a str>) -> bool {
    fn collect(value: &serde_json::Value, all: &mut Vec<String>, chunks: &mut String) {
        match value {
            serde_json::Value::String(s) => all.push(s.clone()),
            serde_json::Value::Array(items) => items.iter().for_each(|v| collect(v, all, chunks)),
            serde_json::Value::Object(map) => {
                for (key, v) in map {
                    match v {
                        serde_json::Value::String(s) if key == "text" => chunks.push_str(s),
                        _ => {}
                    }
                    collect(v, all, chunks);
                }
            }
            _ => {}
        }
    }
    let Ok(events) = serde_json::from_str::<serde_json::Value>(events_json) else {
        return true;
    };
    let (mut all, mut chunks) = (Vec::new(), String::new());
    collect(&events, &mut all, &mut chunks);
    secrets
        .into_iter()
        .filter(|secret| secret.len() >= MIN_SECRET_LEN)
        .flat_map(variants)
        .any(|needle| {
            chunks.contains(needle.as_str()) || all.iter().any(|s| s.contains(needle.as_str()))
        })
}

/// What replaces a secret value in text shown to the user.
pub const REDACTED: &str = "[REDACTED]";

/// `text` with each of `secrets`, and each encoded form of it (see `variants`), replaced by `REDACTED`.
/// Secrets shorter than `MIN_SECRET_LEN` are left alone, as in `leaks_secret`.
pub fn redact<'a>(text: &str, secrets: impl IntoIterator<Item = &'a str>) -> String {
    let mut needles: Vec<_> = secrets
        .into_iter()
        .filter(|secret| secret.len() >= MIN_SECRET_LEN)
        .flat_map(variants)
        .collect();
    // Longest first, so a form that contains a shorter one is replaced whole.
    needles.sort_by_key(|needle| std::cmp::Reverse(needle.len()));
    needles.iter().fold(text.to_owned(), |text, needle| {
        text.replace(needle.as_str(), REDACTED)
    })
}

/// Like `redact`, for text that may have been cut short (a variable preview): a tail that is the start of a
/// secret, at least `MIN_SECRET_LEN` bytes long, is replaced as well.
pub fn redact_preview(text: &str, secrets: &[&str]) -> String {
    let mut out = redact(text, secrets.iter().copied());
    let cut = secrets
        .iter()
        .filter(|secret| secret.len() >= MIN_SECRET_LEN)
        .flat_map(|secret| {
            secret
                .char_indices()
                .map(|(i, c)| i + c.len_utf8())
                .filter(|&len| len >= MIN_SECRET_LEN && out.ends_with(&secret[..len]))
                .max()
        })
        .max();
    if let Some(len) = cut {
        out.truncate(out.len() - len);
        out.push_str(REDACTED);
    }
    out
}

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

    /// Like `put_cell_output`, but a run that leaks one of `secrets` is not cached, and the cell's previous run goes too.
    /// `None` means the secrets could not all be read: nothing can be ruled out, so the run is not cached either.
    /// Returns whether the run was kept.
    pub async fn put_cell_output_unless_secret(
        &self,
        notebook: &str,
        output: CachedOutput,
        secrets: Option<&[&str]>,
    ) -> Result<bool, String> {
        let leaks = secrets.is_none_or(|s| leaks_secret(&output.events_json, s.iter().copied()));
        if leaks {
            self.clear_cell_output(notebook, output.cell_index).await?;
            return Ok(false);
        }
        self.put_cell_output(notebook, output).await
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

    /// Drops the cached runs of every notebook whose path starts with `dir_prefix`, or all of them with `None`.
    pub async fn clear_outputs_under(&self, dir_prefix: Option<&str>) -> Result<(), String> {
        let prefix = dir_prefix.map(str::to_owned);
        self.write(move |conn| {
            conn.execute(
                "DELETE FROM cell_output_cache
                 WHERE ?1 IS NULL OR substr(notebook_path, 1, length(?1)) = ?1",
                [prefix],
            )
            .map(|_| ())
        })
        .await
    }

    /// Deletes every cached cell run, compacts the database and returns the bytes it freed. Only the
    /// `cell_output_cache` rows go: trust, recents, settings and secret metadata are untouched.
    pub async fn clear_all_outputs(&self) -> Result<u64, String> {
        self.write(|conn| {
            let size = |conn: &rusqlite::Connection| -> rusqlite::Result<i64> {
                conn.query_row(
                    "SELECT page_count * page_size FROM pragma_page_count, pragma_page_size",
                    [],
                    |r| r.get(0),
                )
            };
            let before = size(conn)?;
            conn.execute("DELETE FROM cell_output_cache", [])?;
            conn.execute_batch("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);")?;
            Ok(u64::try_from(before - size(conn)?).unwrap_or(0))
        })
        .await
    }

    /// Follows a rename or move: cached cell runs and the recent list move to `to`. For a folder, every
    /// notebook below it moves with it. An entry already at the destination is replaced.
    pub async fn rename_notebook_path(&self, from: &str, to: &str) -> Result<(), String> {
        let (from, to) = (from.to_owned(), to.to_owned());
        self.write(move |conn| {
            for (table, column) in [
                ("cell_output_cache", "notebook_path"),
                ("recent_notebooks", "path"),
                ("notebook_revisions", "notebook_path"),
            ] {
                conn.execute(
                    &format!(
                        "UPDATE OR REPLACE {table} SET {column} = ?2 || substr({column}, length(?1) + 1)
                         WHERE {column} = ?1 OR substr({column}, 1, length(?1) + 1) = ?1 || '/'"
                    ),
                    [&from, &to],
                )?;
            }
            Ok(())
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
    async fn clearing_all_outputs_keeps_everything_else() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        let notes = dir.path().join("a.md");
        std::fs::write(&notes, "# kept").map_err(|e| e.to_string())?;
        db.put_cell_output("/w/a.md", output(0, "x", &"y".repeat(200_000)))
            .await?;
        db.put_cell_output("/w/b.md", output(1, "x", "[]")).await?;
        db.set_workspace_trusted("/w", true).await?;
        db.set_setting("k", "v").await?;
        let notes_path = notes.to_string_lossy().into_owned();
        db.add_recent_notebook(&notes_path, 1).await?;

        assert!(db.clear_all_outputs().await? > 100_000);
        assert!(db.notebook_outputs("/w/a.md").await?.is_empty());
        assert!(db.notebook_outputs("/w/b.md").await?.is_empty());
        assert!(db.is_workspace_trusted("/w").await?);
        assert_eq!(db.get_setting("k").await?.as_deref(), Some("v"));
        assert_eq!(db.list_recent_notebooks().await?.len(), 1);
        assert_eq!(
            std::fs::read_to_string(notes).map_err(|e| e.to_string())?,
            "# kept"
        );
        assert_eq!(db.clear_all_outputs().await?, 0);
        Ok(())
    }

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

    #[test]
    fn a_secret_in_any_event_text_is_detected_even_across_chunks() {
        let events = r#"[{"type":"stream","stream":"stdout","text":"tok-\"ab"},
            {"type":"stream","stream":"stdout","text":"cd\"-9\n"},
            {"type":"table","columns":["c"],"rows":[["x"]],"total_rows":1,"truncated":false}]"#;
        assert!(leaks_secret(events, ["tok-\"abcd\"-9"]));
        assert!(leaks_secret(
            events,
            ["nope", "x\"?"].into_iter().chain(["tok-"])
        ));
        assert!(!leaks_secret(events, ["other-value"]));
        // Too short to be told from ordinary output, so never matched.
        assert!(!leaks_secret(events, ["x", ""]));
        // An unreadable run is never trusted.
        assert!(leaks_secret("not json", ["other-value"]));
    }

    #[test]
    fn encoded_copies_of_a_secret_are_detected() {
        let secret = "s3cr3t-value/9";
        let run =
            |text: &str| format!(r#"[{{"type":"stream","stream":"stdout","text":"{text}"}}]"#);
        // Base64 standard (padded, then unpadded, then inside a header) and percent-encoded copies.
        for text in [
            "czNjcjN0LXZhbHVlLzk=",
            "czNjcjN0LXZhbHVlLzk",
            "Authorization: Basic xx czNjcjN0LXZhbHVlLzk=",
            "s3cr3t-value%2F9",
        ] {
            assert!(leaks_secret(&run(text), [secret]), "{text}");
        }
        assert!(!leaks_secret(&run("nothing to see"), [secret]));
    }

    #[test]
    fn redact_hides_a_secret_and_its_encoded_copies() {
        let secret = "s3cr3t-value/9";
        assert_eq!(
            redact("'s3cr3t-value/9'", [secret]),
            format!("'{REDACTED}'")
        );
        // `variants` matches whole Base64 quartets, so a padded tail can remain; the body must not.
        let hidden = redact("b64 czNjcjN0LXZhbHVlLzk= end", [secret]);
        assert!(
            hidden.contains(REDACTED) && !hidden.contains("czNjcjN0"),
            "{hidden}"
        );
        assert_eq!(redact("nothing to see", [secret]), "nothing to see");
        // Too short to be told from ordinary text.
        assert_eq!(redact("ab ab", ["ab"]), "ab ab");
    }

    #[test]
    fn a_preview_cut_inside_a_secret_hides_its_start() {
        let secret = "s3cr3t-value/9";
        // The kernel cut the preview a few characters into the secret.
        assert_eq!(
            redact_preview("{'key': 's3cr3t-v", &[secret]),
            format!("{{'key': '{REDACTED}")
        );
        assert_eq!(
            redact_preview("'s3cr3t-value/9' and more", &[secret]),
            format!("'{REDACTED}' and more")
        );
        // Fewer than MIN_SECRET_LEN bytes of the secret cannot be told from ordinary text.
        assert_eq!(redact_preview("x = 's3c", &[secret]), "x = 's3c");
        assert_eq!(redact_preview("harmless", &[secret]), "harmless");
    }

    #[tokio::test]
    async fn a_run_with_a_secret_is_never_stored_and_never_comes_back() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        let leaking = r#"[{"type":"stream","stream":"stdout","text":"Ok(\"s3cr3t-value\")"}]"#;
        db.put_cell_output("/w/n.md", output(0, "a", "[]")).await?;
        let kept = db
            .put_cell_output_unless_secret(
                "/w/n.md",
                output(0, "a", leaking),
                Some(&["s3cr3t-value"]),
            )
            .await?;
        assert!(!kept);
        // The earlier run is dropped too, and the database file holds the value nowhere.
        assert!(db.notebook_outputs("/w/n.md").await?.is_empty());
        let raw = std::fs::read(dir.path().join("t.db")).map_err(|e| e.to_string())?;
        assert!(!raw.windows(12).any(|w| w == b"s3cr3t-value"));

        // A clean run is cached; once the secret changes, the purge leaves nothing to read back.
        assert!(
            db.put_cell_output_unless_secret(
                "/w/n.md",
                output(0, "a", "[]"),
                Some(&["s3cr3t-value"])
            )
            .await?
        );
        db.clear_outputs_under(Some("/w/")).await?;
        assert!(db.notebook_outputs("/w/n.md").await?.is_empty());
        Ok(())
    }

    #[tokio::test]
    async fn unreadable_secrets_or_encoded_copies_keep_a_run_out_of_the_cache() -> Result<(), String>
    {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        let clean = r#"[{"type":"stream","stream":"stdout","text":"hello"}]"#;
        // Some secret could not be read: even a harmless run is not stored, and the old one goes.
        db.put_cell_output("/w/n.md", output(0, "a", "[]")).await?;
        assert!(
            !db.put_cell_output_unless_secret("/w/n.md", output(0, "a", clean), None)
                .await?
        );
        assert!(db.notebook_outputs("/w/n.md").await?.is_empty());

        for (text, i) in [
            "czNjcjN0LXZhbHVlLzk=",
            "czNjcjN0LXZhbHVlLzk",
            "s3cr3t-value%2F9",
        ]
        .into_iter()
        .zip(0_i64..)
        {
            let run = format!(r#"[{{"type":"stream","stream":"stdout","text":"{text}"}}]"#);
            let stored = db
                .put_cell_output_unless_secret(
                    "/w/n.md",
                    output(i, "a", &run),
                    Some(&["s3cr3t-value/9"]),
                )
                .await?;
            assert!(!stored, "{text}");
        }
        assert!(db.notebook_outputs("/w/n.md").await?.is_empty());
        Ok(())
    }

    #[tokio::test]
    async fn clearing_under_a_prefix_spares_other_folders_and_none_clears_all() -> Result<(), String>
    {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        for path in ["/a/n.md", "/a/sub/n.md", "/ab/n.md"] {
            db.put_cell_output(path, output(0, "a", "[]")).await?;
        }
        db.clear_outputs_under(Some("/a/")).await?;
        assert!(db.notebook_outputs("/a/n.md").await?.is_empty());
        assert!(db.notebook_outputs("/a/sub/n.md").await?.is_empty());
        assert_eq!(db.notebook_outputs("/ab/n.md").await?.len(), 1);
        db.clear_outputs_under(None).await?;
        assert!(db.notebook_outputs("/ab/n.md").await?.is_empty());
        Ok(())
    }

    #[tokio::test]
    async fn a_rename_moves_the_cached_runs_of_a_notebook_and_of_a_folder() -> Result<(), String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let db = open(&dir)?;
        for path in ["/a/n.md", "/a/sub/m.md", "/ab/n.md"] {
            db.put_cell_output(path, output(0, "a", "[]")).await?;
        }
        db.rename_notebook_path("/a/n.md", "/a/renamed.md").await?;
        assert!(db.notebook_outputs("/a/n.md").await?.is_empty());
        assert_eq!(db.notebook_outputs("/a/renamed.md").await?.len(), 1);
        db.rename_notebook_path("/a", "/z").await?;
        assert_eq!(db.notebook_outputs("/z/sub/m.md").await?.len(), 1);
        assert_eq!(db.notebook_outputs("/z/renamed.md").await?.len(), 1);
        // A sibling that only shares the prefix stays put.
        assert_eq!(db.notebook_outputs("/ab/n.md").await?.len(), 1);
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
