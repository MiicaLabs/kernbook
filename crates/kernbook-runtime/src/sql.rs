//! Embedded SQL engine for `sql` cells: one in-memory DuckDB connection per session.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

use kernbook_core::{ExecutionEvent, KernelStatus, VariableInfo, VariableSource};

use crate::{Error, Result};

/// Rows sent to the UI; the rest are only counted.
pub const MAX_ROWS: usize = 500;

#[derive(Default)]
struct Inner {
    #[cfg(feature = "duckdb")]
    conn: Mutex<Option<duckdb::Connection>>,
    #[cfg(feature = "duckdb")]
    interrupt: Mutex<Option<Arc<duckdb::InterruptHandle>>>,
    /// Folder that relative file paths in queries resolve from.
    search_dir: Mutex<Option<PathBuf>>,
    /// A connection exists. Atomic so the status can be read while a query holds the lock.
    active: AtomicBool,
    /// A query is running.
    busy: AtomicBool,
}

/// Cheap to clone: clones share the same connection.
#[derive(Clone, Default)]
pub struct SqlEngine(Arc<Inner>);

#[cfg(feature = "duckdb")]
fn locked<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl SqlEngine {
    /// Whether a connection is open (it opens on the first query).
    pub fn is_active(&self) -> bool {
        self.0.active.load(Ordering::Relaxed)
    }

    /// Relative paths in queries (`'data.csv'`, `read_csv('x.csv')`) resolve from `dir`.
    /// It is applied before every run, so it follows folder changes and survives a reset.
    pub fn set_search_dir(&self, dir: Option<PathBuf>) {
        #[cfg(feature = "duckdb")]
        {
            *locked(&self.0.search_dir) = dir;
        }
        #[cfg(not(feature = "duckdb"))]
        drop(dir);
    }

    /// Runs `code` (statements separated by `;`) and reports through `on_event`, ending with `Completed`.
    /// A SQL error is an `Error` event, not an `Err`.
    pub async fn execute(
        &self,
        code: &str,
        mut on_event: impl FnMut(ExecutionEvent),
    ) -> Result<()> {
        on_event(ExecutionEvent::Status {
            status: KernelStatus::Busy,
        });
        let inner = self.0.clone();
        let code = code.to_string();
        let events = tokio::task::spawn_blocking(move || inner.run(&code))
            .await
            .map_err(|e| Error::Kernel(e.to_string()))??;
        events.into_iter().for_each(on_event);
        Ok(())
    }

    /// Cancels the running query; returns whether one was running.
    pub fn interrupt(&self) -> bool {
        let running = self.0.busy.load(Ordering::Relaxed);
        #[cfg(feature = "duckdb")]
        if running && let Some(handle) = locked(&self.0.interrupt).as_ref() {
            handle.interrupt();
        }
        running
    }

    /// The tables and views of the connection; empty while none is open or a query is running.
    /// A table shows its row count, a view only its column count: counting a view would run its query.
    pub async fn list_variables(&self) -> Result<Vec<VariableInfo>> {
        let inner = self.0.clone();
        tokio::task::spawn_blocking(move || inner.variables())
            .await
            .map_err(|e| Error::Kernel(e.to_string()))?
    }

    /// Drops the connection and every table in it; the next query opens a fresh one.
    pub async fn reset(&self) {
        self.interrupt();
        let inner = self.0.clone();
        // Waits for an interrupted query to release the connection.
        tokio::task::spawn_blocking(move || inner.close())
            .await
            .unwrap_or_default();
    }
}

#[cfg(feature = "duckdb")]
impl Inner {
    fn close(&self) {
        *locked(&self.conn) = None;
        *locked(&self.interrupt) = None;
        self.active.store(false, Ordering::Relaxed);
    }

    fn variables(&self) -> Result<Vec<VariableInfo>> {
        use std::sync::TryLockError;
        let guard = match self.conn.try_lock() {
            Ok(guard) => guard,
            Err(TryLockError::Poisoned(e)) => e.into_inner(),
            // A query holds the connection: listing would wait for it.
            Err(TryLockError::WouldBlock) => return Ok(Vec::new()),
        };
        let Some(conn) = guard.as_ref() else {
            return Ok(Vec::new());
        };
        let kernel = |e: duckdb::Error| Error::Kernel(e.to_string());
        let mut stmt = conn
            .prepare(
                "SELECT t.table_schema, t.table_name, t.table_type, count(c.column_name)
                 FROM information_schema.tables t
                 LEFT JOIN information_schema.columns c
                   ON c.table_catalog = t.table_catalog
                  AND c.table_schema = t.table_schema
                  AND c.table_name = t.table_name
                 WHERE t.table_catalog <> 'system' AND t.table_schema <> 'information_schema'
                 GROUP BY ALL ORDER BY 1, 2",
            )
            .map_err(kernel)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            })
            .map_err(kernel)?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(kernel)?;

        let quote = |id: &str| format!("\"{}\"", id.replace('"', "\"\""));
        Ok(rows
            .into_iter()
            .map(|(schema, table, kind, cols)| {
                let is_view = kind == "VIEW";
                let preview = if is_view {
                    format!("{cols} cols · view")
                } else {
                    let count = conn.query_row(
                        &format!("SELECT count(*) FROM {}.{}", quote(&schema), quote(&table)),
                        [],
                        |r| r.get::<_, i64>(0),
                    );
                    match count {
                        Ok(rows) => format!("{cols} cols · {rows} rows"),
                        Err(_) => format!("{cols} cols"),
                    }
                };
                VariableInfo {
                    name: if schema == "main" {
                        table
                    } else {
                        format!("{schema}.{table}")
                    },
                    var_type: if is_view { "view" } else { "table" }.into(),
                    value_preview: preview,
                    source: VariableSource::Duckdb,
                }
            })
            .collect())
    }

    fn run(&self, code: &str) -> Result<Vec<ExecutionEvent>> {
        let started = Instant::now();
        let mut conn = locked(&self.conn);
        if conn.is_none() {
            let opened =
                duckdb::Connection::open_in_memory().map_err(|e| Error::Kernel(e.to_string()))?;
            *locked(&self.interrupt) = Some(opened.interrupt_handle());
            *conn = Some(opened);
            self.active.store(true, Ordering::Relaxed);
        }
        let Some(conn) = conn.as_ref() else {
            return Ok(Vec::new());
        };

        // The setting is a comma-separated list, so a folder name containing a comma is not supported.
        if let Some(dir) = locked(&self.search_dir).as_ref() {
            let dir = dir.to_string_lossy().replace('\'', "''");
            run_statement(conn, &format!("SET file_search_path = '{dir}'"))
                .map_err(Error::Kernel)?;
        }

        self.busy.store(true, Ordering::Relaxed);
        let mut table = None;
        let mut failure = None;
        for statement in split_statements(code) {
            match run_statement(conn, &statement) {
                Ok(result) => table = result.or(table),
                Err(message) => {
                    failure = Some(message);
                    break;
                }
            }
        }
        self.busy.store(false, Ordering::Relaxed);

        let mut events = Vec::new();
        match (failure, table) {
            (Some(evalue), _) => events.push(ExecutionEvent::Error {
                ename: "SQL error".into(),
                evalue,
                traceback: Vec::new(),
            }),
            (None, Some((columns, rows, total_rows))) => events.push(ExecutionEvent::Table {
                columns,
                truncated: total_rows > rows.len(),
                rows,
                total_rows,
            }),
            (None, None) => {}
        }
        events.push(ExecutionEvent::Status {
            status: KernelStatus::Idle,
        });
        events.push(ExecutionEvent::Completed {
            duration_ms: started.elapsed().as_millis(),
        });
        Ok(events)
    }
}

#[cfg(not(feature = "duckdb"))]
impl Inner {
    fn close(&self) {}

    fn variables(&self) -> Result<Vec<VariableInfo>> {
        Ok(Vec::new())
    }

    fn run(&self, _code: &str) -> Result<Vec<ExecutionEvent>> {
        Err(Error::Kernel("this build has no DuckDB engine".into()))
    }
}

/// Columns, the first `MAX_ROWS` rows as text, and the total row count.
#[cfg(feature = "duckdb")]
type Rows = (Vec<String>, Vec<Vec<String>>, usize);

/// Runs one statement; `None` when it returns no columns (DDL).
#[cfg(feature = "duckdb")]
fn run_statement(
    conn: &duckdb::Connection,
    sql: &str,
) -> std::result::Result<Option<Rows>, String> {
    use duckdb::arrow::array::Array;
    use duckdb::arrow::util::display::array_value_to_string;

    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let mut stream = stmt.stream_arrow([]).map_err(|e| e.to_string())?;
    let columns: Vec<String> = stream
        .get_schema()
        .fields()
        .iter()
        .map(|f| f.name().clone())
        .collect();
    let mut rows = Vec::new();
    let mut total = 0;
    // Batches are fetched lazily, so counting past the cap stays cheap and an interrupt ends the loop.
    for batch in &mut stream {
        let batch = batch.map_err(|e| e.to_string())?;
        for row in 0..batch.num_rows() {
            total += 1;
            if rows.len() < MAX_ROWS {
                rows.push(
                    batch
                        .columns()
                        .iter()
                        .map(|col| {
                            // logical_nulls also covers the untyped NULL column that `is_null` misses.
                            if col.logical_nulls().is_some_and(|n| n.is_null(row)) {
                                Ok("NULL".to_string())
                            } else {
                                array_value_to_string(col.as_ref(), row)
                            }
                        })
                        .collect::<std::result::Result<Vec<_>, _>>()
                        .map_err(|e| e.to_string())?,
                );
            }
        }
    }
    Ok((!columns.is_empty()).then_some((columns, rows, total)))
}

/// Splits on `;` outside quotes and comments; drops segments with no code.
/// Dollar-quoted strings (`$$ ... $$`) are not recognised.
pub fn split_statements(sql: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut has_code = false;
    let mut chars = sql.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\'' | '"' => {
                has_code = true;
                cur.push(c);
                // A doubled quote closes and reopens the string, which is the same thing.
                for n in chars.by_ref() {
                    cur.push(n);
                    if n == c {
                        break;
                    }
                }
            }
            '-' if chars.peek() == Some(&'-') => {
                cur.push(c);
                for n in chars.by_ref() {
                    cur.push(n);
                    if n == '\n' {
                        break;
                    }
                }
            }
            '/' if chars.peek() == Some(&'*') => {
                cur.push(c);
                cur.extend(chars.next());
                let mut prev = ' ';
                for n in chars.by_ref() {
                    cur.push(n);
                    if prev == '*' && n == '/' {
                        break;
                    }
                    prev = n;
                }
            }
            ';' => {
                if has_code {
                    out.push(cur.trim().to_string());
                }
                cur.clear();
                has_code = false;
            }
            _ => {
                has_code |= !c.is_whitespace();
                cur.push(c);
            }
        }
    }
    if has_code {
        out.push(cur.trim().to_string());
    }
    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn splits_outside_quotes_and_comments() {
        let parts = split_statements(
            "SELECT 'a;b'; -- c;d\nSELECT \"x;\" /* ; */ FROM t;;  -- only a comment\n",
        );
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0], "SELECT 'a;b'");
        assert!(parts[1].ends_with("FROM t"));
    }

    #[cfg(feature = "duckdb")]
    async fn run(engine: &SqlEngine, code: &str) -> Vec<ExecutionEvent> {
        let mut events = Vec::new();
        engine.execute(code, |e| events.push(e)).await.unwrap();
        events
    }

    #[cfg(feature = "duckdb")]
    fn table(events: &[ExecutionEvent]) -> (&[String], &[Vec<String>], usize, bool) {
        events
            .iter()
            .find_map(|e| match e {
                ExecutionEvent::Table {
                    columns,
                    rows,
                    total_rows,
                    truncated,
                } => Some((columns.as_slice(), rows.as_slice(), *total_rows, *truncated)),
                _ => None,
            })
            .unwrap()
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn select_returns_a_table() {
        let events = run(
            &SqlEngine::default(),
            "SELECT 42 AS answer, NULL AS nothing",
        )
        .await;
        let (columns, rows, total, truncated) = table(&events);
        assert_eq!(columns, ["answer", "nothing"]);
        assert_eq!(rows, [["42", "NULL"]]);
        assert_eq!((total, truncated), (1, false));
        assert!(matches!(
            events.last(),
            Some(ExecutionEvent::Completed { .. })
        ));
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn tables_persist_across_cells_until_reset() {
        let engine = SqlEngine::default();
        assert!(!engine.is_active());
        run(
            &engine,
            "CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (1), (2);",
        )
        .await;
        assert!(engine.is_active());
        let events = run(&engine, "SELECT sum(n) AS s FROM t").await;
        assert_eq!(table(&events).1, [["3"]]);

        engine.reset().await;
        assert!(!engine.is_active());
        let events = run(&engine, "SELECT * FROM t").await;
        assert!(
            events
                .iter()
                .any(|e| matches!(e, ExecutionEvent::Error { .. }))
        );
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn reset_clears_the_tables_of_every_clone() {
        let engine = SqlEngine::default();
        let next_notebook = engine.clone();
        run(&engine, "CREATE TABLE t (n INTEGER)").await;
        assert_eq!(engine.list_variables().await.unwrap().len(), 1);

        next_notebook.reset().await;
        assert!(engine.list_variables().await.unwrap().is_empty());
        assert!(!engine.is_active());
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn relative_paths_resolve_from_the_search_dir_even_after_a_reset() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("sample.csv"), "id,name\n1,ada\n2,linus\n").unwrap();
        let engine = SqlEngine::default();
        engine.set_search_dir(Some(dir.path().to_path_buf()));

        for _ in 0..2 {
            let events = run(&engine, "SELECT * FROM 'sample.csv' ORDER BY id").await;
            let (columns, rows, ..) = table(&events);
            assert_eq!(columns, ["id", "name"]);
            assert_eq!(rows, [["1", "ada"], ["2", "linus"]]);
            engine.reset().await;
        }
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn search_dir_with_an_apostrophe_is_escaped() {
        let dir = tempfile::tempdir().unwrap();
        let quoted = dir.path().join("l'atelier");
        std::fs::create_dir(&quoted).unwrap();
        std::fs::write(quoted.join("x.csv"), "n\n7\n").unwrap();
        let engine = SqlEngine::default();
        engine.set_search_dir(Some(quoted));

        let events = run(&engine, "SELECT n FROM 'x.csv'").await;
        assert_eq!(table(&events).1, [["7"]]);
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn lists_tables_with_rows_and_views_without_running_them() {
        let engine = SqlEngine::default();
        assert!(engine.list_variables().await.unwrap().is_empty());

        // Counting `slow` would scan 10^12 rows: it must only be described, never queried.
        run(
            &engine,
            "CREATE TABLE t (a INTEGER, b VARCHAR); INSERT INTO t VALUES (1, 'x'), (2, 'y');
             CREATE VIEW slow AS SELECT i FROM range(1000000000000) r(i);
             CREATE SCHEMA s; CREATE TABLE s.u (n INTEGER);",
        )
        .await;
        let vars =
            tokio::time::timeout(std::time::Duration::from_secs(10), engine.list_variables())
                .await
                .unwrap()
                .unwrap();

        let got: Vec<_> = vars
            .iter()
            .map(|v| {
                (
                    v.name.as_str(),
                    v.var_type.as_str(),
                    v.value_preview.as_str(),
                )
            })
            .collect();
        assert_eq!(
            got,
            [
                ("slow", "view", "1 cols · view"),
                ("t", "table", "2 cols · 2 rows"),
                ("s.u", "table", "1 cols · 0 rows"),
            ]
        );
        assert!(vars.iter().all(|v| v.source == VariableSource::Duckdb));

        engine.reset().await;
        assert!(engine.list_variables().await.unwrap().is_empty());
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn caps_rows_but_reports_the_total() {
        let events = run(&SqlEngine::default(), "SELECT * FROM range(1200)").await;
        let (_, rows, total, truncated) = table(&events);
        assert_eq!((rows.len(), total, truncated), (MAX_ROWS, 1200, true));
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn sql_errors_become_error_events() {
        let events = run(&SqlEngine::default(), "SELEC 1").await;
        assert!(events.iter().any(|e| matches!(
            e,
            ExecutionEvent::Error { ename, evalue, .. } if ename == "SQL error" && !evalue.is_empty()
        )));
        assert!(matches!(
            events.last(),
            Some(ExecutionEvent::Completed { .. })
        ));
    }

    #[cfg(feature = "duckdb")]
    #[tokio::test]
    async fn interrupt_stops_a_long_query() {
        let engine = SqlEngine::default();
        let runner = engine.clone();
        let task = tokio::spawn(async move {
            run(
                &runner,
                "SELECT count(*) FROM range(100000000000) a, range(1000) b",
            )
            .await
        });
        // Interrupt until the query ends: a single call is lost when the blocking task starts late.
        while !task.is_finished() {
            engine.interrupt();
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        let events = task.await.unwrap();
        assert!(
            events
                .iter()
                .any(|e| matches!(e, ExecutionEvent::Error { .. }))
        );
    }
}
