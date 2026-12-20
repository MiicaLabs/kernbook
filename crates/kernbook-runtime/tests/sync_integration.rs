//! Git sync against a real local bare remote, credential confinement, the GitHub Device Flow against a
//! loopback server, the `.kernbook` manifest, the update check and the CSP. Deterministic: no network, no `gh`,
//! no keychain. Only `git` must be installed. Run with `cargo test -p kernbook-runtime --test sync_integration`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use kernbook_runtime::git::askpass::AskpassDir;
use kernbook_runtime::git::auth::{StoredToken, strip_credentials};
use kernbook_runtime::git::types::{
    GitHubDeviceFlowStatus as S, GitPullStrategy, GitSyncErrorKind,
};
use kernbook_runtime::git::{
    DeviceFlowConfig, DeviceFlowRegistry, TokenStore, abort_sync, commit, github_repo,
    github_token_allowed, init, pull, push, redact, status,
};
use kernbook_runtime::manifest::types::{DiagnosticLevel, WorkspaceManifest};
use kernbook_runtime::manifest::{parse_manifest, read_manifest, write_manifest};
use kernbook_runtime::updates::check_for_updates;
use kernbook_runtime::updates::types::UpdateStatus;
use zeroize::Zeroizing;

type TestResult = Result<(), Box<dyn std::error::Error>>;

// ---------------------------------------------------------------- shared helpers

/// A store that never holds a token, so Git runs on its own credentials only.
struct NoStore;

impl TokenStore for NoStore {
    fn load(&self) -> Result<Option<StoredToken>, String> {
        Ok(None)
    }
    fn save(&self, _: &str, _: &str) -> Result<(), String> {
        Ok(())
    }
    fn delete(&self) -> Result<(), String> {
        Ok(())
    }
}

/// An in-memory token store that records what the Device Flow saved.
#[derive(Default)]
struct MemStore(Mutex<Option<(String, String)>>);

impl TokenStore for MemStore {
    fn load(&self) -> Result<Option<StoredToken>, String> {
        let saved = self.0.lock().map_err(|e| e.to_string())?.clone();
        Ok(saved.map(|(login, token)| StoredToken {
            login,
            token: Zeroizing::new(token),
        }))
    }
    fn save(&self, login: &str, token: &str) -> Result<(), String> {
        *self.0.lock().map_err(|e| e.to_string())? = Some((login.into(), token.into()));
        Ok(())
    }
    fn delete(&self) -> Result<(), String> {
        *self.0.lock().map_err(|e| e.to_string())? = None;
        Ok(())
    }
}

/// Plain `git` for test setup, isolated from the developer's configuration.
fn tgit(dir: &Path, args: &[&str]) -> Result<String, Box<dyn std::error::Error>> {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .output()?;
    if !out.status.success() {
        return Err(format!("git {args:?}: {}", String::from_utf8_lossy(&out.stderr)).into());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Local identity, so the commits made through the public API do not depend on the user's global config.
fn configure(dir: &Path) -> TestResult {
    tgit(dir, &["config", "user.name", "Test"])?;
    tgit(dir, &["config", "user.email", "test@example.com"])?;
    tgit(dir, &["config", "commit.gpgsign", "false"])?;
    Ok(())
}

// ---------------------------------------------------------------- (a) Git sync end to end

const FIRST: &str = "# Notes\n\nfirst line\n";

#[test]
fn bare_remote_two_clones_conflict_abort_leaves_a_clean_tree() -> TestResult {
    let root = tempfile::tempdir()?;
    let bare = root.path().join("remote.git");
    std::fs::create_dir_all(&bare)?;
    tgit(&bare, &["init", "--bare"])?;
    tgit(&bare, &["symbolic-ref", "HEAD", "refs/heads/main"])?;
    let (a, b) = (root.path().join("a"), root.path().join("b"));
    std::fs::create_dir_all(&a)?;

    // init through the public API, then the first commit and push.
    let created = init(&a)?;
    assert!(created.is_repo);
    tgit(&a, &["symbolic-ref", "HEAD", "refs/heads/main"])?;
    configure(&a)?;
    tgit(&a, &["remote", "add", "origin", &bare.to_string_lossy()])?;
    std::fs::write(a.join("notes.md"), FIRST)?;
    let first = commit(&a, "add notes")?;
    assert_eq!(
        (first.files_committed, first.summary.as_str()),
        (1, "add notes")
    );
    let pushed = push(&a, &NoStore)?;
    assert!(pushed.ok, "{pushed:?}");

    // The second clone pulls a later commit fast-forward.
    tgit(root.path(), &["clone", &bare.to_string_lossy(), "b"])?;
    configure(&b)?;
    let second = "# Notes\n\nfirst line\nsecond line\n";
    std::fs::write(a.join("notes.md"), second)?;
    commit(&a, "add second line")?;
    assert!(push(&a, &NoStore)?.ok);
    let pulled = pull(&b, GitPullStrategy::FfOnly, &NoStore)?;
    assert!(pulled.ok, "{pulled:?}");
    assert_eq!(std::fs::read_to_string(b.join("notes.md"))?, second);
    assert_eq!(status(&b)?.behind, 0);

    // Both sides now edit the same line: b pushes first, a pulls with a rebase and hits the conflict.
    std::fs::write(
        b.join("notes.md"),
        "# Notes\n\nfirst line\nfrom the second clone\n",
    )?;
    commit(&b, "edit in b")?;
    assert!(push(&b, &NoStore)?.ok);
    let mine = "# Notes\n\nfirst line\nfrom the first clone\n";
    std::fs::write(a.join("notes.md"), mine)?;
    commit(&a, "edit in a")?;
    let clash = pull(&a, GitPullStrategy::Rebase, &NoStore)?;
    assert!(!clash.ok);
    let error = clash.error.ok_or("a conflict must be reported")?;
    assert_eq!(error.kind, GitSyncErrorKind::Conflict);
    assert_eq!(error.conflicted_files, ["notes.md"]);
    let during = status(&a)?;
    assert!(during.has_conflicts);
    assert_eq!(during.conflicted_files, ["notes.md"]);

    // Abort restores the local commit and a clean tree.
    let aborted = abort_sync(&a)?;
    assert!(aborted.ok, "{aborted:?}");
    let after = status(&a)?;
    assert!(!after.has_conflicts && after.conflicted_files.is_empty());
    assert!(after.staged.is_empty() && after.modified.is_empty() && after.untracked.is_empty());
    assert_eq!(tgit(&a, &["status", "--porcelain"])?, "");

    // The Markdown file is exactly what was written: no conflict markers, no process or port data.
    let text = std::fs::read_to_string(a.join("notes.md"))?;
    assert_eq!(text, mine);
    for volatile in ["<<<<<<<", ">>>>>>>", "127.0.0.1", "localhost"] {
        assert!(!text.contains(volatile), "{volatile} in the note");
    }
    assert!(!text.contains(&std::process::id().to_string()));
    Ok(())
}

#[test]
fn pull_and_push_without_origin_report_no_remote() -> TestResult {
    let dir = tempfile::tempdir()?;
    init(dir.path())?;
    configure(dir.path())?;
    for result in [
        pull(dir.path(), GitPullStrategy::FfOnly, &NoStore)?,
        push(dir.path(), &NoStore)?,
    ] {
        assert!(!result.ok);
        assert_eq!(
            result.error.map(|e| e.kind),
            Some(GitSyncErrorKind::NoRemote)
        );
    }
    Ok(())
}

// ---------------------------------------------------------------- (b) credential rules

#[test]
fn a_token_is_only_ever_sent_to_https_github_com() {
    for allowed in [
        "https://github.com/owner/repo.git",
        "https://github.com/owner/repo",
    ] {
        assert!(github_token_allowed(allowed), "{allowed}");
    }
    for refused in [
        "https://evil.com/github.com/r.git",
        "http://github.com/owner/r.git",
        "https://github.com.evil.org/owner/r.git",
        "https://github.com@evil.com/owner/r.git",
        "https://evil.com\\@github.com/owner/r.git",
        "https://github.com:8443/owner/r.git",
        "https://gist.github.com/owner/r.git",
        "git@github.com:owner/r.git",
        "ssh://git@github.com/owner/r.git",
        "file:///tmp/remote.git",
        "/tmp/remote.git",
    ] {
        assert!(!github_token_allowed(refused), "{refused}");
    }
    // A lookalike host never yields a repository name either.
    assert_eq!(github_repo("https://evil.com/github.com/o/r.git"), None);
    assert_eq!(
        github_repo("git@github.com:o/r.git").as_deref(),
        Some("o/r")
    );
}

#[test]
fn askpass_helper_holds_no_secret_and_is_removed_on_drop() -> TestResult {
    let askpass = AskpassDir::create()?;
    let (dir, script) = (askpass.dir().to_path_buf(), askpass.script().to_path_buf());
    let body = std::fs::read(&script)?;
    let text = String::from_utf8(body)?;
    // The script only echoes environment variables: redaction changes nothing but the public username.
    assert_eq!(redact(&text, &[]), text.replace("x-access-token@", "***@"));
    assert!(text.contains("$KERNBOOK_GIT_TOKEN"));
    // The public username appears only inside the github.com prompt pattern; no other host is answered.
    assert!(text.contains("https://github.com"));
    assert!(!text.contains("evil"));

    // With an empty environment the helper prints nothing but blank answers.
    let out = Command::new(&script)
        .arg("Password for 'https://github.com': ")
        .env_clear()
        .output()?;
    assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "");
    assert!(dir.exists());
    drop(askpass);
    assert!(!dir.exists() && !script.exists());
    Ok(())
}

#[test]
fn redactor_strips_every_token_shape() {
    let samples = [
        "gho_AbC123xyz",
        "ghp_AbC123xyz",
        "ghu_AbC123xyz",
        "ghs_AbC123xyz",
        "ghr_AbC123xyz",
        "github_pat_11AABBCC_ddEEff00",
    ];
    for token in samples {
        let out = redact(&format!("fatal: token {token} was rejected"), &[]);
        assert!(!out.contains(token), "{token} survived: {out}");
        assert!(out.contains("[REDACTED]"), "{out}");
    }
    let out = redact(
        "remote: https://octo:hunter2pw@github.com/o/r.git device dc_0123456789",
        &["dc_0123456789"],
    );
    assert!(
        !out.contains("hunter2pw") && !out.contains("dc_0123456789"),
        "{out}"
    );
    assert!(out.contains("https://***@github.com/o/r.git"));
    assert_eq!(
        strip_credentials("https://x-access-token:abc123@github.com/o/r.git"),
        "https://github.com/o/r.git"
    );
}

// ---------------------------------------------------------------- Device Flow against a loopback server

/// A loopback HTTP server answering each path from a queue of `(status, body)`; the last answer repeats.
struct Mock {
    base: String,
    hits: Arc<Mutex<Vec<String>>>,
    stop: Arc<AtomicBool>,
    addr: SocketAddr,
}

/// Reads one request, consumes its body and returns its path.
fn read_request(stream: &mut TcpStream) -> Option<String> {
    let mut data = Vec::new();
    let mut buf = [0u8; 1024];
    let head_end = loop {
        let n = stream.read(&mut buf).ok().filter(|n| *n > 0)?;
        data.extend_from_slice(&buf[..n]);
        if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
    };
    let head = String::from_utf8_lossy(&data[..head_end]).into_owned();
    let length: usize = head
        .lines()
        .find_map(|l| {
            l.to_ascii_lowercase()
                .strip_prefix("content-length:")
                .map(|v| v.trim().parse().unwrap_or(0))
        })
        .unwrap_or(0);
    while data.len() < head_end + length {
        let n = stream.read(&mut buf).ok().filter(|n| *n > 0)?;
        data.extend_from_slice(&buf[..n]);
    }
    head.split_whitespace().nth(1).map(str::to_owned)
}

impl Mock {
    fn new(routes: Vec<(&'static str, Vec<(u16, String)>)>) -> std::io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let addr = listener.local_addr()?;
        let hits = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let mut queues: HashMap<&str, VecDeque<(u16, String)>> =
            routes.into_iter().map(|(p, r)| (p, r.into())).collect();
        let (seen, halt) = (hits.clone(), stop.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                if halt.load(Ordering::Relaxed) {
                    break;
                }
                let Ok(mut stream) = stream else { continue };
                let Some(path) = read_request(&mut stream) else {
                    continue;
                };
                seen.lock().unwrap().push(path.clone());
                let (status, body) = match queues.get_mut(path.as_str()) {
                    Some(q) if q.len() > 1 => q.pop_front(),
                    Some(q) => q.front().cloned(),
                    None => None,
                }
                .unwrap_or((404, "{}".into()));
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        Ok(Self {
            base: format!("http://{addr}"),
            hits,
            stop,
            addr,
        })
    }

    fn hits(&self, path: &str) -> usize {
        self.hits
            .lock()
            .unwrap()
            .iter()
            .filter(|p| *p == path)
            .count()
    }

    fn config(&self) -> DeviceFlowConfig {
        DeviceFlowConfig {
            client_id: "client123".into(),
            oauth_base: self.base.clone(),
            api_base: self.base.clone(),
            allow_insecure: true,
        }
    }
}

impl Drop for Mock {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        let _ = TcpStream::connect(self.addr);
    }
}

const DEVICE_CODE: &str = "dc_0123456789abcdef";
const TOKEN: &str = "gho_TestTokenValue123";
const CODE: &str = "/login/device/code";
const ACCESS: &str = "/login/oauth/access_token";

fn code_reply() -> (u16, String) {
    (
        200,
        format!(
            r#"{{"device_code":"{DEVICE_CODE}","user_code":"ABCD-1234","verification_uri":"https://github.com/login/device","expires_in":900,"interval":0}}"#
        ),
    )
}

fn oauth_error(code: &str) -> (u16, String) {
    (200, format!(r#"{{"error":"{code}"}}"#))
}

fn granted() -> (u16, String) {
    (
        200,
        format!(r#"{{"access_token":"{TOKEN}","token_type":"bearer","scope":"repo"}}"#),
    )
}

#[test]
fn device_flow_pending_slow_down_then_authorized_stores_the_token() -> TestResult {
    let mock = Mock::new(vec![
        (CODE, vec![code_reply()]),
        (
            ACCESS,
            vec![
                oauth_error("authorization_pending"),
                oauth_error("slow_down"),
                granted(),
            ],
        ),
        ("/user", vec![(200, r#"{"login":"octo-cat"}"#.into())]),
    ])?;
    let (cfg, store, registry) = (
        mock.config(),
        MemStore::default(),
        DeviceFlowRegistry::default(),
    );
    let challenge = registry.start(&cfg)?;
    assert_eq!(challenge.user_code, "ABCD-1234");
    assert_eq!(
        challenge.verification_uri,
        "https://github.com/login/device"
    );

    let t0 = Instant::now();
    let first = registry.poll_at(&cfg, &store, &challenge.flow_id, t0);
    assert_eq!((first.status, first.interval_secs), (S::Pending, 0));
    let slow = registry.poll_at(&cfg, &store, &challenge.flow_id, t0);
    assert_eq!((slow.status, slow.interval_secs), (S::Pending, 5));
    // Polled again before the interval ends: answered locally, GitHub is not asked.
    let early = registry.poll_at(
        &cfg,
        &store,
        &challenge.flow_id,
        t0 + Duration::from_secs(3),
    );
    assert_eq!(early.status, S::Pending);
    assert_eq!(mock.hits(ACCESS), 2);
    assert!(store.load()?.is_none());

    let done = registry.poll_at(
        &cfg,
        &store,
        &challenge.flow_id,
        t0 + Duration::from_secs(6),
    );
    assert_eq!(
        (done.status, done.username.as_deref()),
        (S::Authorized, Some("octo-cat"))
    );
    let stored = store.load()?.ok_or("token not stored")?;
    assert_eq!(
        (stored.login.as_str(), stored.token.as_str()),
        ("octo-cat", TOKEN)
    );
    assert!(!format!("{done:?}").contains(TOKEN));
    Ok(())
}

#[test]
fn device_flow_denied_expired_and_unknown_end_without_storing() -> TestResult {
    for (reply, expected) in [("access_denied", S::Denied), ("expired_token", S::Expired)] {
        let mock = Mock::new(vec![
            (CODE, vec![code_reply()]),
            (ACCESS, vec![oauth_error(reply)]),
        ])?;
        let (cfg, store, registry) = (
            mock.config(),
            MemStore::default(),
            DeviceFlowRegistry::default(),
        );
        let challenge = registry.start(&cfg)?;
        let outcome = registry.poll(&cfg, &store, &challenge.flow_id);
        assert_eq!(outcome.status, expected, "{reply}");
        assert!(store.load()?.is_none());
        // The flow is gone once it ended.
        assert_eq!(
            registry.poll(&cfg, &store, &challenge.flow_id).status,
            S::Error
        );
    }
    Ok(())
}

#[test]
fn device_flow_cancel_wipes_the_flow_and_errors_never_carry_secrets() -> TestResult {
    let mock = Mock::new(vec![
        (CODE, vec![code_reply()]),
        (
            ACCESS,
            vec![(
                200,
                format!(
                    r#"{{"error":"server_error","error_description":"bad {DEVICE_CODE} and {TOKEN}"}}"#
                ),
            )],
        ),
    ])?;
    let (cfg, store, registry) = (
        mock.config(),
        MemStore::default(),
        DeviceFlowRegistry::default(),
    );
    let challenge = registry.start(&cfg)?;
    let failed = registry.poll(&cfg, &store, &challenge.flow_id);
    assert_eq!(failed.status, S::Error);
    let shown = format!("{failed:?}");
    assert!(
        !shown.contains(DEVICE_CODE) && !shown.contains(TOKEN),
        "{shown}"
    );

    registry.cancel(&challenge.flow_id);
    let hits = mock.hits(ACCESS);
    let cancelled = registry.poll(&cfg, &store, &challenge.flow_id);
    assert_eq!(cancelled.status, S::Cancelled);
    assert_eq!(
        mock.hits(ACCESS),
        hits,
        "a cancelled flow must not ask GitHub again"
    );
    Ok(())
}

#[test]
fn device_flow_needs_a_client_id() {
    let cfg = DeviceFlowConfig {
        client_id: String::new(),
        oauth_base: "http://127.0.0.1:9".into(),
        api_base: "http://127.0.0.1:9".into(),
        allow_insecure: true,
    };
    assert_eq!(
        DeviceFlowRegistry::default().start(&cfg).err().as_deref(),
        Some("oauth_not_configured")
    );
}

// ---------------------------------------------------------------- (c) the .kernbook manifest

fn sample_manifest() -> Result<WorkspaceManifest, Box<dyn std::error::Error>> {
    parse_manifest(
        "schema_version = 1\n\n[workspace]\nname = \"demo\"\ndefault_language = \"sql\"\n\
         ignore_paths = [\"data\", \"build/out\"]\n\n[runtimes]\nenabled = [\"sql\", \"go\"]\n\n\
         [sync]\ndefault_branch = \"main\"\nauto_fetch = true\n",
    )
    .manifest
    .ok_or_else(|| "the sample manifest must parse".into())
}

#[test]
fn manifest_write_then_read_round_trips_byte_for_byte() -> TestResult {
    let dir = tempfile::tempdir()?;
    assert!(read_manifest(dir.path())?.is_none());
    let manifest = sample_manifest()?;
    assert!(write_manifest(dir.path(), &manifest)?.ok);
    let read = read_manifest(dir.path())?.ok_or("manifest not found")?;
    assert_eq!(read.manifest.as_ref(), Some(&manifest));
    let bytes = std::fs::read(dir.path().join(".kernbook"))?;
    assert!(write_manifest(dir.path(), &manifest)?.ok);
    assert_eq!(std::fs::read(dir.path().join(".kernbook"))?, bytes);
    // Only the manifest is left behind: the temp file was renamed away.
    assert_eq!(std::fs::read_dir(dir.path())?.count(), 1);
    Ok(())
}

#[test]
fn manifest_with_secrets_is_rejected_on_read_and_the_file_is_untouched() -> TestResult {
    for text in [
        "schema_version = 1\napi_key = \"abc\"\n",
        "schema_version = 1\n[secrets]\nanything = \"x\"\n",
        "schema_version = 1\n[env]\nHOME = \"/x\"\n",
        "schema_version = 1\n[workspace]\nname = \"n\"\n[sync]\ngithub_token = \"x\"\n",
        "schema_version = 1\n[runtimes]\npassword = \"x\"\n",
    ] {
        let parsed = parse_manifest(text);
        assert!(parsed.manifest.is_none(), "{text}");
        assert!(
            parsed
                .diagnostics
                .iter()
                .any(|d| d.level == DiagnosticLevel::Error),
            "{text}"
        );
        let dir = tempfile::tempdir()?;
        std::fs::write(dir.path().join(".kernbook"), text)?;
        let read = read_manifest(dir.path())?.ok_or("file not found")?;
        assert!(read.manifest.is_none(), "{text}");
        assert_eq!(std::fs::read_to_string(dir.path().join(".kernbook"))?, text);
    }
    Ok(())
}

#[test]
fn an_invalid_manifest_is_never_written() -> TestResult {
    let dir = tempfile::tempdir()?;
    let mut manifest = sample_manifest()?;
    manifest.workspace.ignore_paths = vec!["../escape".into()];
    let result = write_manifest(dir.path(), &manifest)?;
    assert!(!result.ok && !result.diagnostics.is_empty());
    manifest.workspace.ignore_paths = vec!["/etc".into()];
    assert!(!write_manifest(dir.path(), &manifest)?.ok);
    assert_eq!(std::fs::read_dir(dir.path())?.count(), 0);
    Ok(())
}

/// A `.kernbook` can only describe a workspace: writing one, or reading one that claims trust, never trusts it.
#[tokio::test]
async fn an_untrusted_workspace_stays_untrusted_after_a_manifest_is_written() -> TestResult {
    let state = tempfile::tempdir()?;
    let workspace = tempfile::tempdir()?;
    let root = std::fs::canonicalize(workspace.path())?;
    let key = root.to_string_lossy().into_owned();
    let db = kernbook_storage::db::DbWriter::open(state.path().join("kernbook.db"))?;
    assert!(!db.is_workspace_trusted(&key).await?);

    assert!(write_manifest(&root, &sample_manifest()?)?.ok);
    read_manifest(&root)?.ok_or("manifest not found")?;
    assert!(!db.is_workspace_trusted(&key).await?);
    assert!(db.list_trusted_workspaces().await?.is_empty());

    // A hand-written manifest that claims trust is only an unknown field.
    std::fs::write(
        root.join(".kernbook"),
        "schema_version = 1\ntrusted = true\n[workspace]\ntrusted = true\n",
    )?;
    let read = read_manifest(&root)?.ok_or("manifest not found")?;
    assert!(
        read.diagnostics
            .iter()
            .all(|d| d.level == DiagnosticLevel::Warning)
    );
    assert!(!db.is_workspace_trusted(&key).await?);
    Ok(())
}

// ---------------------------------------------------------------- (d) update check and CSP

/// Answers one request on loopback and returns the URL.
fn serve(status: &str, body: &str) -> (String, std::thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!(
        "http://127.0.0.1:{}/latest",
        listener.local_addr().unwrap().port()
    );
    let reply = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let handle = std::thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            read_request(&mut stream);
            let _ = stream.write_all(reply.as_bytes());
        }
    });
    (url, handle)
}

const PAGE: &str = "https://github.com/MiicaLabs/kernbook/releases/tag/v1.0.1";

fn release(tag: &str, page: &str, draft: bool, prerelease: bool) -> String {
    format!(
        r#"{{"tag_name":"{tag}","html_url":"{page}","draft":{draft},"prerelease":{prerelease},"published_at":"2026-01-02T03:04:05Z"}}"#
    )
}

fn check(
    current: &str,
    status: &str,
    body: &str,
) -> kernbook_runtime::updates::types::UpdateCheckResult {
    let (url, server) = serve(status, body);
    let result = check_for_updates(current, &url);
    server.join().unwrap();
    result
}

#[test]
fn update_check_reports_newer_equal_and_older_releases() {
    let body = release("v1.0.1", PAGE, false, false);
    let newer = check("1.0.0", "200 OK", &body);
    assert_eq!(newer.status, UpdateStatus::UpdateAvailable);
    assert_eq!(newer.latest_version.as_deref(), Some("1.0.1"));
    assert_eq!(newer.release_url.as_deref(), Some(PAGE));
    assert_eq!(
        check("1.0.1", "200 OK", &body).status,
        UpdateStatus::UpToDate
    );
    assert_eq!(
        check("2.0.0", "200 OK", &body).status,
        UpdateStatus::UpToDate
    );
    // A beta of the same version is older than the release.
    assert_eq!(
        check("1.0.1-beta.1", "200 OK", &body).status,
        UpdateStatus::UpdateAvailable
    );
}

#[test]
fn update_check_ignores_prereleases_drafts_malformed_and_http_errors() {
    let foreign = "https://example.com/MiicaLabs/kernbook/releases/tag/v9.0.0";
    let cases = [
        ("200 OK", release("v9.0.0", PAGE, false, true)),
        ("200 OK", release("v9.0.0", PAGE, true, false)),
        ("200 OK", release("v9.0.0", foreign, false, false)),
        ("200 OK", release("not-a-version", PAGE, false, false)),
        ("200 OK", "{ not json".to_owned()),
        ("200 OK", r#"{"tag_name":"v9.0.0"}"#.to_owned()),
        (
            "403 Forbidden",
            r#"{"message":"rate limit exceeded"}"#.to_owned(),
        ),
        ("500 Internal Server Error", "{}".to_owned()),
    ];
    for (status, body) in cases {
        let result = check("1.0.0", status, &body);
        assert_eq!(result.status, UpdateStatus::Unavailable, "{status} {body}");
        assert!(result.latest_version.is_none() && result.release_url.is_none());
    }
}

#[test]
fn csp_still_only_allows_the_tauri_ipc_for_connections() -> TestResult {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/desktop/src-tauri/tauri.conf.json");
    let conf: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path)?)?;
    let csp = conf["app"]["security"]["csp"]
        .as_str()
        .ok_or("no CSP in tauri.conf.json")?;
    // The update check and Git sync run in the Rust backend, so the webview gains no network permission.
    assert_eq!(
        csp,
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'none'; form-action 'none'"
    );
    let connect = csp
        .split(';')
        .map(str::trim)
        .find(|d| d.starts_with("connect-src"))
        .ok_or("no connect-src directive")?;
    for open in [
        "*",
        "https:",
        "http:",
        "github.com",
        "api.github.com",
        "ws:",
        "wss:",
    ] {
        assert!(
            !connect.split_whitespace().any(|s| s == open),
            "{open} in {connect}"
        );
    }
    assert!(!csp.contains("unsafe-eval") && !csp.contains("script-src 'unsafe-inline'"));
    Ok(())
}
