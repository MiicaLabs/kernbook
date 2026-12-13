//! Verified downloads for Auto-Configure. A file is kept only when its SHA-256 matches the value
//! pinned in the code, and plain HTTP is accepted for loopback only (the tests' local server).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use sha2::{Digest, Sha256};
use tokio::sync::{Notify, mpsc};

use crate::{Error, Result};

const CHUNK: usize = 64 * 1024;
/// A progress line every this many bytes.
const LOG_EVERY: u64 = 8 * 1024 * 1024;

/// Downloads `url` to `dest` and keeps it only if its SHA-256 equals `sha256` (hex).
/// Returns `Ok(false)` when `cancel` fired: the transfer stops and nothing is left on disk.
/// Progress, the computed digest and the verdict go to `log`, one line at a time.
pub async fn fetch_verified(
    url: &str,
    sha256: &str,
    dest: &Path,
    cancel: &Notify,
    mut log: impl FnMut(String),
) -> Result<bool> {
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let job = Job {
        url: url.to_owned(),
        sha256: sha256.to_ascii_lowercase(),
        dest: dest.to_owned(),
        stop: stop.clone(),
        log: tx,
    };
    let mut task = tokio::task::spawn_blocking(move || job.run());
    let mut cancelled = false;
    let outcome = loop {
        tokio::select! {
            Some(line) = rx.recv() => log(line),
            () = cancel.notified(), if !cancelled => {
                cancelled = true;
                stop.store(true, Ordering::Relaxed);
            }
            done = &mut task => break done,
        }
    };
    while let Ok(line) = rx.try_recv() {
        log(line);
    }
    outcome.map_err(|e| Error::Kernel(e.to_string()))?
}

struct Job {
    url: String,
    sha256: String,
    dest: PathBuf,
    stop: Arc<AtomicBool>,
    log: mpsc::UnboundedSender<String>,
}

impl Job {
    fn say(&self, line: String) {
        self.log.send(line).unwrap_or_default();
    }

    fn run(&self) -> Result<bool> {
        let part = PathBuf::from(format!("{}.part", self.dest.display()));
        let result = self.transfer(&part);
        // Whatever happened, a partial or rejected file is not left behind.
        if !matches!(result, Ok(true)) {
            std::fs::remove_file(&part).unwrap_or_default();
        }
        result
    }

    fn transfer(&self, part: &Path) -> Result<bool> {
        let loopback = self.url.starts_with("http://127.0.0.1:");
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .https_only(!loopback)
            .timeout_connect(Some(Duration::from_secs(30)))
            .timeout_per_read(Some(Duration::from_secs(60)))
            .build()
            .into();
        self.say(format!("Downloading {}", self.url));
        let mut response = agent
            .get(&self.url)
            .call()
            .map_err(|e| Error::Kernel(format!("download failed: {e}")))?;
        let total = response.body().content_length();
        let mut body = response.body_mut().as_reader();

        let mut file = std::fs::File::create(part)?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0; CHUNK];
        let (mut received, mut logged) = (0u64, 0u64);
        loop {
            if self.stop.load(Ordering::Relaxed) {
                return Ok(false);
            }
            let n = body
                .read(&mut buf)
                .map_err(|e| Error::Kernel(format!("download interrupted: {e}")))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            file.write_all(&buf[..n])?;
            received += n as u64;
            if received - logged >= LOG_EVERY {
                logged = received;
                self.say(progress(received, total));
            }
        }
        file.flush()?;
        drop(file);
        self.say(progress(received, total));

        let actual = format!("{:x}", hasher.finalize());
        if actual != self.sha256 {
            self.say(format!(
                "SHA-256 mismatch: expected {}, got {actual}",
                self.sha256
            ));
            return Err(Error::Kernel(
                "the download does not match its pinned SHA-256".into(),
            ));
        }
        self.say(format!("SHA-256 verified: {actual}"));
        std::fs::rename(part, &self.dest)?;
        Ok(true)
    }
}

fn progress(received: u64, total: Option<u64>) -> String {
    let mb = |b: u64| b as f64 / 1_048_576.0;
    match total {
        Some(total) => format!("  {:.1} of {:.1} MB", mb(received), mb(total)),
        None => format!("  {:.1} MB", mb(received)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    type TestResult = std::result::Result<(), Box<dyn std::error::Error>>;

    /// Serves `body` once over plain HTTP on loopback; `slow` sends it in pieces so a cancel can land.
    fn serve(body: Vec<u8>, slow: bool) -> std::io::Result<String> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let url = format!("http://127.0.0.1:{}/file", listener.local_addr()?.port());
        std::thread::spawn(move || {
            let Ok((mut stream, _)) = listener.accept() else {
                return;
            };
            let mut request = [0; 1024];
            stream.read(&mut request).unwrap_or_default();
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            stream.write_all(head.as_bytes()).unwrap_or_default();
            for piece in body.chunks(if slow { 1024 } else { body.len().max(1) }) {
                if stream.write_all(piece).is_err() {
                    return;
                }
                if slow {
                    std::thread::sleep(Duration::from_millis(20));
                }
            }
        });
        Ok(url)
    }

    fn digest(bytes: &[u8]) -> String {
        format!("{:x}", Sha256::digest(bytes))
    }

    #[tokio::test]
    async fn keeps_a_file_whose_digest_matches() -> TestResult {
        let dir = tempfile::tempdir()?;
        let dest = dir.path().join("tool");
        let body = b"hello kernbook".to_vec();
        let url = serve(body.clone(), false)?;
        let mut lines = Vec::new();
        let done = fetch_verified(
            &url,
            &digest(&body).to_uppercase(),
            &dest,
            &Notify::new(),
            |l| lines.push(l),
        )
        .await?;
        assert!(done);
        assert_eq!(std::fs::read(&dest)?, body);
        assert!(lines.iter().any(|l| l.starts_with("SHA-256 verified")));
        assert!(!dir.path().join("tool.part").exists());
        Ok(())
    }

    #[tokio::test]
    async fn rejects_and_removes_a_file_whose_digest_differs() -> TestResult {
        let dir = tempfile::tempdir()?;
        let dest = dir.path().join("tool");
        let url = serve(b"tampered".to_vec(), false)?;
        let mut lines = Vec::new();
        let err = fetch_verified(&url, &digest(b"expected"), &dest, &Notify::new(), |l| {
            lines.push(l)
        })
        .await
        .err()
        .ok_or("a mismatch must fail")?;
        assert!(err.to_string().contains("SHA-256"));
        assert!(lines.iter().any(|l| l.starts_with("SHA-256 mismatch")));
        assert!(!dest.exists() && !dir.path().join("tool.part").exists());
        Ok(())
    }

    #[tokio::test]
    async fn cancel_stops_the_transfer_and_cleans_up() -> TestResult {
        let dir = tempfile::tempdir()?;
        let dest = dir.path().join("tool");
        let body = vec![7u8; 512 * 1024];
        let url = serve(body.clone(), true)?;
        let cancel = Arc::new(Notify::new());
        let trigger = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(150)).await;
            trigger.notify_one();
        });
        let done = fetch_verified(&url, &digest(&body), &dest, &cancel, |_| {}).await?;
        assert!(!done);
        assert!(!dest.exists() && !dir.path().join("tool.part").exists());
        Ok(())
    }

    #[tokio::test]
    async fn refuses_plain_http_outside_loopback() -> TestResult {
        let dir = tempfile::tempdir()?;
        let err = fetch_verified(
            "http://example.com/x",
            "00",
            &dir.path().join("x"),
            &Notify::new(),
            |_| {},
        )
        .await
        .err()
        .ok_or("plain http must be refused")?;
        assert!(err.to_string().contains("download failed"));
        Ok(())
    }
}
