//! The revision history of each notebook. Revisions live in SQLite only: the `.md` file never carries them.
//!
//! A revision is a full copy of the notebook text at one save, so any of them can be shown, compared and
//! restored without replaying anything. A save that changes nothing adds no revision.

use crate::db::DbWriter;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::time::{SystemTime, UNIX_EPOCH};

/// Revisions kept per notebook; the oldest go first.
pub const MAX_REVISIONS: i64 = 300;
/// A notebook text over this size is not kept as a revision.
pub const MAX_REVISION_BYTES: usize = 4 * 1024 * 1024;
const MAX_TITLE_CHARS: usize = 120;

/// Where a revision came from.
pub mod source {
    pub const SAVE: &str = "save";
    pub const RESTORE: &str = "restore";
    pub const GIT: &str = "git";
    /// The file changed outside the app, or the app met it for the first time.
    pub const EXTERNAL: &str = "external";
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Revision {
    pub id: i64,
    pub notebook_path: String,
    pub sha: String,
    /// A name the user gave; absent means the interface describes the change itself.
    pub title: Option<String>,
    /// `kernbook_core::ChangeSummary` as JSON.
    pub change: String,
    pub source: String,
    /// The revision this one grew from: the previous save, or the one a restore went back to.
    pub parent_id: Option<i64>,
    /// The Git commit that holds exactly this text, once there is one.
    pub git_commit_oid: Option<String>,
    pub created_at: i64,
    pub bytes: i64,
}

const COLUMNS: &str = "id, notebook_path, sha, title, change_json, source, parent_id, git_commit_oid, created_at, length(content)";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Revision> {
    Ok(Revision {
        id: r.get(0)?,
        notebook_path: r.get(1)?,
        sha: r.get(2)?,
        title: r.get(3)?,
        change: r.get(4)?,
        source: r.get(5)?,
        parent_id: r.get(6)?,
        git_commit_oid: r.get(7)?,
        created_at: r.get(8)?,
        bytes: r.get(9)?,
    })
}

pub fn content_sha(content: &str) -> String {
    Sha256::digest(content.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX))
}

pub(crate) fn create_table(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS notebook_revisions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            notebook_path TEXT NOT NULL,
            sha TEXT NOT NULL,
            content TEXT NOT NULL,
            title TEXT,
            change_json TEXT NOT NULL,
            source TEXT NOT NULL,
            parent_id INTEGER,
            git_commit_oid TEXT,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS notebook_revisions_by_notebook
            ON notebook_revisions (notebook_path, id);",
    )
}

fn latest(conn: &Connection, notebook: &str) -> rusqlite::Result<Option<(Revision, String)>> {
    conn.query_row(
        &format!(
            "SELECT {COLUMNS}, content FROM notebook_revisions
             WHERE notebook_path = ?1 ORDER BY id DESC LIMIT 1"
        ),
        [notebook],
        |r| Ok((row(r)?, r.get(10)?)),
    )
    .optional()
}

impl DbWriter {
    /// Records `content` as the newest revision of `notebook`, unless it equals the newest one.
    ///
    /// `describe` receives the text of the previous revision (none for the first) and returns the change as
    /// JSON; it runs inside the write, so the comparison and the insert cannot be separated by another save.
    /// `restored_from` is the revision a restore went back to: it becomes the parent, so the history branches
    /// from there. Returns the new revision, or none when nothing was recorded.
    pub async fn add_revision(
        &self,
        notebook: &str,
        content: String,
        source: &str,
        restored_from: Option<i64>,
        describe: impl FnOnce(Option<&str>, &str) -> String + Send + 'static,
    ) -> Result<Option<Revision>, String> {
        if content.len() > MAX_REVISION_BYTES {
            return Ok(None);
        }
        let (notebook, source) = (notebook.to_owned(), source.to_owned());
        self.write(move |conn| {
            let sha = content_sha(&content);
            let previous = latest(conn, &notebook)?;
            if previous.as_ref().is_some_and(|(rev, _)| rev.sha == sha) {
                return Ok(None);
            }
            let parent = restored_from.or(previous.as_ref().map(|(rev, _)| rev.id));
            let change = describe(previous.as_ref().map(|(_, text)| text.as_str()), &content);
            let tx = conn.transaction()?;
            tx.execute(
                "INSERT INTO notebook_revisions
                   (notebook_path, sha, content, change_json, source, parent_id, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![notebook, sha, content, change, source, parent, now()],
            )?;
            let id = tx.last_insert_rowid();
            prune(&tx, &notebook)?;
            let revision = tx.query_row(
                &format!("SELECT {COLUMNS} FROM notebook_revisions WHERE id = ?1"),
                [id],
                row,
            )?;
            tx.commit()?;
            Ok(Some(revision))
        })
        .await
    }

    /// The newest revision of the notebook with its text.
    pub async fn latest_revision(
        &self,
        notebook: &str,
    ) -> Result<Option<(Revision, String)>, String> {
        let notebook = notebook.to_owned();
        self.write(move |conn| latest(conn, &notebook)).await
    }

    /// Every revision of the notebook, newest first, without their text.
    pub async fn list_revisions(&self, notebook: &str) -> Result<Vec<Revision>, String> {
        let notebook = notebook.to_owned();
        self.write(move |conn| {
            let mut stmt = conn.prepare(&format!(
                "SELECT {COLUMNS} FROM notebook_revisions WHERE notebook_path = ?1 ORDER BY id DESC"
            ))?;
            stmt.query_map([notebook], row)?.collect()
        })
        .await
    }

    /// One revision of the notebook with its text; none when it belongs to another notebook.
    pub async fn get_revision(
        &self,
        notebook: &str,
        id: i64,
    ) -> Result<Option<(Revision, String)>, String> {
        let notebook = notebook.to_owned();
        self.write(move |conn| {
            conn.query_row(
                &format!(
                    "SELECT {COLUMNS}, content FROM notebook_revisions
                     WHERE id = ?1 AND notebook_path = ?2"
                ),
                params![id, notebook],
                |r| Ok((row(r)?, r.get(10)?)),
            )
            .optional()
        })
        .await
    }

    /// Names a revision; an empty name goes back to the description of the change.
    pub async fn rename_revision(
        &self,
        notebook: &str,
        id: i64,
        title: &str,
    ) -> Result<bool, String> {
        let notebook = notebook.to_owned();
        let title: String = title.trim().chars().take(MAX_TITLE_CHARS).collect();
        let title = (!title.is_empty()).then_some(title);
        self.write(move |conn| {
            conn.execute(
                "UPDATE notebook_revisions SET title = ?3 WHERE id = ?1 AND notebook_path = ?2",
                params![id, notebook, title],
            )
            .map(|n| n > 0)
        })
        .await
    }

    /// Marks the revision of `notebook` that holds exactly the committed text as part of Git commit `oid`.
    /// Returns whether one matched.
    pub async fn tag_revision_git(
        &self,
        notebook: &str,
        content: &str,
        oid: &str,
    ) -> Result<bool, String> {
        let (notebook, sha, oid) = (notebook.to_owned(), content_sha(content), oid.to_owned());
        self.write(move |conn| {
            conn.execute(
                "UPDATE notebook_revisions SET git_commit_oid = ?3
                 WHERE id = (SELECT id FROM notebook_revisions
                             WHERE notebook_path = ?1 AND sha = ?2 ORDER BY id DESC LIMIT 1)",
                params![notebook, sha, oid],
            )
            .map(|n| n > 0)
        })
        .await
    }
}

/// Drops the oldest revisions past the cap. A revision that pointed at one of them becomes a root.
fn prune(conn: &Connection, notebook: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE notebook_revisions SET parent_id = NULL
         WHERE notebook_path = ?1
           AND parent_id IN (SELECT id FROM notebook_revisions WHERE notebook_path = ?1
                             ORDER BY id DESC LIMIT -1 OFFSET ?2)",
        params![notebook, MAX_REVISIONS],
    )?;
    conn.execute(
        "DELETE FROM notebook_revisions
         WHERE id IN (SELECT id FROM notebook_revisions WHERE notebook_path = ?1
                      ORDER BY id DESC LIMIT -1 OFFSET ?2)",
        params![notebook, MAX_REVISIONS],
    )?;
    Ok(())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn open(dir: &tempfile::TempDir) -> DbWriter {
        DbWriter::open(dir.path().join("k.db")).unwrap()
    }

    fn describe(prev: Option<&str>, _new: &str) -> String {
        format!("{{\"first\":{}}}", prev.is_none())
    }

    async fn add(db: &DbWriter, path: &str, text: &str) -> Option<Revision> {
        db.add_revision(path, text.into(), source::SAVE, None, describe)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn each_save_adds_a_revision_that_points_at_the_previous_one() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        let a = add(&db, "/w/n.md", "one").await.unwrap();
        let b = add(&db, "/w/n.md", "two").await.unwrap();
        assert_eq!(a.parent_id, None);
        assert_eq!(b.parent_id, Some(a.id));
        assert_eq!(a.change, "{\"first\":true}");
        assert_eq!(b.change, "{\"first\":false}");
        let listed = db.list_revisions("/w/n.md").await.unwrap();
        assert_eq!(
            listed.iter().map(|r| r.id).collect::<Vec<_>>(),
            [b.id, a.id]
        );
    }

    #[tokio::test]
    async fn an_unchanged_text_adds_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        add(&db, "/w/n.md", "same").await.unwrap();
        assert!(add(&db, "/w/n.md", "same").await.is_none());
        assert_eq!(db.list_revisions("/w/n.md").await.unwrap().len(), 1);
        // Going back to an older text is a change, though.
        add(&db, "/w/n.md", "other").await.unwrap();
        assert!(add(&db, "/w/n.md", "same").await.is_some());
    }

    #[tokio::test]
    async fn notebooks_keep_separate_histories() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        let a = add(&db, "/w/a.md", "x").await.unwrap();
        add(&db, "/w/b.md", "x").await.unwrap();
        assert_eq!(db.list_revisions("/w/a.md").await.unwrap().len(), 1);
        // A revision cannot be read through another notebook.
        assert!(db.get_revision("/w/b.md", a.id).await.unwrap().is_none());
        let (rev, text) = db.get_revision("/w/a.md", a.id).await.unwrap().unwrap();
        assert_eq!((rev.id, text.as_str()), (a.id, "x"));
    }

    #[tokio::test]
    async fn a_restore_branches_the_history_from_the_revision_it_went_back_to() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        let a = add(&db, "/w/n.md", "one").await.unwrap();
        add(&db, "/w/n.md", "two").await.unwrap();
        let restored = db
            .add_revision(
                "/w/n.md",
                "one again".into(),
                source::RESTORE,
                Some(a.id),
                describe,
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(restored.parent_id, Some(a.id));
        assert_eq!(restored.source, "restore");
        // The next save grows from the newest revision, not from the one restored.
        let next = add(&db, "/w/n.md", "three").await.unwrap();
        assert_eq!(next.parent_id, Some(restored.id));
    }

    #[tokio::test]
    async fn a_revision_can_be_named_and_unnamed() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        let a = add(&db, "/w/n.md", "one").await.unwrap();
        assert!(
            db.rename_revision("/w/n.md", a.id, "  Before the refactor  ")
                .await
                .unwrap()
        );
        let (rev, _) = db.get_revision("/w/n.md", a.id).await.unwrap().unwrap();
        assert_eq!(rev.title.as_deref(), Some("Before the refactor"));
        db.rename_revision("/w/n.md", a.id, "   ").await.unwrap();
        let (rev, _) = db.get_revision("/w/n.md", a.id).await.unwrap().unwrap();
        assert_eq!(rev.title, None);
        assert!(!db.rename_revision("/w/other.md", a.id, "x").await.unwrap());
        let long = "é".repeat(500);
        db.rename_revision("/w/n.md", a.id, &long).await.unwrap();
        let (rev, _) = db.get_revision("/w/n.md", a.id).await.unwrap().unwrap();
        assert_eq!(rev.title.unwrap().chars().count(), MAX_TITLE_CHARS);
    }

    #[tokio::test]
    async fn a_git_commit_marks_the_revision_that_holds_its_text() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        add(&db, "/w/n.md", "one").await.unwrap();
        add(&db, "/w/n.md", "two").await.unwrap();
        assert!(
            db.tag_revision_git("/w/n.md", "one", "abc123")
                .await
                .unwrap()
        );
        assert!(
            !db.tag_revision_git("/w/n.md", "never saved", "def456")
                .await
                .unwrap()
        );
        let listed = db.list_revisions("/w/n.md").await.unwrap();
        assert_eq!(listed[1].git_commit_oid.as_deref(), Some("abc123"));
        assert_eq!(listed[0].git_commit_oid, None);
    }

    #[tokio::test]
    async fn the_oldest_revisions_go_first_and_children_become_roots() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        for i in 0..(MAX_REVISIONS + 3) {
            add(&db, "/w/n.md", &format!("text {i}")).await.unwrap();
        }
        let listed = db.list_revisions("/w/n.md").await.unwrap();
        assert_eq!(i64::try_from(listed.len()).unwrap(), MAX_REVISIONS);
        let oldest = listed.last().unwrap();
        assert_eq!(oldest.parent_id, None);
        // The text of the newest one is intact.
        let (_, text) = db
            .get_revision("/w/n.md", listed[0].id)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(text, format!("text {}", MAX_REVISIONS + 2));
    }

    #[tokio::test]
    async fn the_history_follows_a_renamed_notebook_and_folder() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        add(&db, "/a/n.md", "one").await.unwrap();
        db.rename_notebook_path("/a/n.md", "/a/m.md").await.unwrap();
        assert!(db.list_revisions("/a/n.md").await.unwrap().is_empty());
        assert_eq!(db.list_revisions("/a/m.md").await.unwrap().len(), 1);
        db.rename_notebook_path("/a", "/z").await.unwrap();
        assert_eq!(db.list_revisions("/z/m.md").await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_huge_text_is_not_kept() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir);
        let huge = "x".repeat(MAX_REVISION_BYTES + 1);
        assert!(add(&db, "/w/n.md", &huge).await.is_none());
        assert!(db.list_revisions("/w/n.md").await.unwrap().is_empty());
    }
}
