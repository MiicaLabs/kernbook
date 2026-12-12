use rusqlite::Connection;
use std::path::PathBuf;
use tokio::sync::{mpsc, oneshot};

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
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS trusted_workspaces (
                path TEXT PRIMARY KEY,
                trusted_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS cell_output_cache (
                notebook_path TEXT NOT NULL,
                cell_hash TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (notebook_path, cell_hash)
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
}
