//! Git operations on the open workspace: status, init, commit, pull, push and abort, plus the GitHub
//! sign-in state and its Doctor check. Everything runs `git` (and `gh`) directly, never through a shell.
//!
//! Pull and push try three credential tiers in turn, each retried once: Git on its own, a token from
//! `gh auth token`, then the token stored by the Device Flow. Tokens reach Git only through the static
//! `GIT_ASKPASS` helper of [`AskpassDir`] and only for `https://github.com`.

use std::ffi::OsString;
use std::io::Read;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::{Duration, Instant};

use kernbook_core::{CheckSeverity, DoctorCheck};
use zeroize::Zeroizing;

use super::askpass::{AskpassDir, TOKEN_USERNAME};
use super::auth::{TokenStore, github_repo, github_token_allowed, redact, strip_credentials};
use super::device_flow::oauth_client_id;
use super::types::*;
use crate::toolpath;

const LOCAL_TIMEOUT: Duration = Duration::from_secs(10);
const NETWORK_TIMEOUT: Duration = Duration::from_secs(45);
const GH_TOKEN_TIMEOUT: Duration = Duration::from_secs(5);
const GH_STATUS_TIMEOUT: Duration = Duration::from_secs(8);
/// Longest output or message sent to the UI.
const MAX_TEXT: usize = 4000;

// ---------------------------------------------------------------- process runner

/// `PATH` with the usual tool directories appended (never written to the process environment).
fn enriched_path() -> OsString {
    let mut dirs: Vec<PathBuf> = std::env::split_paths(&toolpath::augmented_path()).collect();
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let extra = ["/opt/homebrew/bin", "/usr/local/bin"]
        .map(PathBuf::from)
        .into_iter()
        .chain(home.map(|h| h.join(".local/bin")));
    for dir in extra {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    std::env::join_paths(dirs).unwrap_or_default()
}

fn find_program(name: &str) -> Option<PathBuf> {
    std::env::split_paths(&enriched_path())
        .map(|dir| dir.join(name))
        .find(|p| toolpath::is_executable(p))
}

struct Run {
    success: bool,
    timed_out: bool,
    stdout: String,
    stderr: String,
}

fn kill_group(pgid: u32) {
    let Ok(pgid) = i32::try_from(pgid) else {
        return;
    };
    // SAFETY: `kill` takes plain integers; a negative pid addresses the process group.
    unsafe {
        libc::kill(-pgid, libc::SIGKILL);
    }
}

fn drain(reader: impl Read + Send + 'static) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = reader.take(1 << 20).read_to_end(&mut buf);
        buf
    })
}

/// Runs `program args` in its own process group and kills the whole group when `timeout` passes.
fn run(
    program: &Path,
    args: &[OsString],
    envs: &[(&str, &str)],
    timeout: Duration,
) -> std::io::Result<Run> {
    let mut command = Command::new(program);
    command
        .args(args)
        .env("PATH", enriched_path())
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_EDITOR", "true")
        .env("GH_PROMPT_DISABLED", "1")
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    if std::env::var_os("GIT_SSH_COMMAND").is_none() {
        // A host-key or passphrase question must fail instead of waiting for a terminal.
        command.env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes");
    }
    command.envs(envs.iter().copied());
    let mut child = command.spawn()?;
    let pgid = child.id();
    let out = child.stdout.take().map(drain);
    let err = child.stderr.take().map(drain);

    let deadline = Instant::now() + timeout;
    let (status, timed_out) = loop {
        if let Some(status) = child.try_wait()? {
            break (Some(status), false);
        }
        if Instant::now() >= deadline {
            kill_group(pgid);
            let _ = child.wait();
            break (None, true);
        }
        std::thread::sleep(Duration::from_millis(15));
    };
    // Anything the leader left behind would hold the pipes open and block the readers.
    kill_group(pgid);
    let text = |h: Option<std::thread::JoinHandle<Vec<u8>>>| {
        h.and_then(|h| h.join().ok())
            .map(|b| String::from_utf8_lossy(&b).into_owned())
            .unwrap_or_default()
    };
    Ok(Run {
        success: status.is_some_and(|s| s.success()),
        timed_out,
        stdout: text(out),
        stderr: text(err),
    })
}

/// A token handed to Git through the askpass helper.
struct Cred<'a> {
    askpass: &'a AskpassDir,
    token: &'a str,
}

fn run_git(
    workspace: Option<&Path>,
    args: &[&str],
    timeout: Duration,
    cred: Option<&Cred>,
) -> Result<Run, String> {
    let git = find_program("git").ok_or("git was not found on this machine")?;
    let mut full: Vec<OsString> = Vec::new();
    if let Some(ws) = workspace {
        full.extend(["-C".into(), ws.into()]);
    }
    // A repository's own config must not start programs (a file system monitor) or reach other hosts
    // through submodules while Kernbook holds a token.
    for setting in [
        "core.fsmonitor=false",
        "fetch.recurseSubmodules=false",
        "submodule.recurse=false",
    ] {
        full.extend(["-c".into(), setting.into()]);
    }
    if cred.is_some() {
        // The askpass helper matches Git's prompt whole; a path in the prompt would hide the token.
        for setting in ["credential.helper=", "credential.useHttpPath=false"] {
            full.extend(["-c".into(), setting.into()]);
        }
    }
    full.extend(args.iter().map(OsString::from));
    let mut envs: Vec<(&str, &str)> = Vec::new();
    if let Some(c) = cred {
        envs.extend([
            ("KERNBOOK_GIT_USERNAME", TOKEN_USERNAME),
            ("KERNBOOK_GIT_TOKEN", c.token),
        ]);
    }
    let askpass_path = cred.map(|c| c.askpass.script().to_string_lossy().into_owned());
    if let Some(path) = &askpass_path {
        envs.push(("GIT_ASKPASS", path));
    }
    let mut result =
        run(&git, &full, &envs, timeout).map_err(|e| format!("could not run git: {e}"))?;
    let secrets: Vec<&str> = cred.map(|c| c.token).into_iter().collect();
    result.stdout = redact(&result.stdout, &secrets);
    result.stderr = redact(&result.stderr, &secrets);
    Ok(result)
}

/// Stdout of a local git command that must succeed.
fn git_ok(ws: &Path, args: &[&str]) -> Result<String, String> {
    let run = run_git(Some(ws), args, LOCAL_TIMEOUT, None)?;
    if run.timed_out {
        return Err(format!(
            "git {} timed out",
            args.first().copied().unwrap_or_default()
        ));
    }
    if run.success {
        Ok(run.stdout)
    } else {
        Err(truncate(format!(
            "git {} failed: {}",
            args.first().copied().unwrap_or_default(),
            run.stderr.trim()
        )))
    }
}

fn truncate(text: String) -> String {
    if text.chars().count() <= MAX_TEXT {
        text
    } else {
        text.chars().take(MAX_TEXT).collect()
    }
}

// ---------------------------------------------------------------- repository state

fn is_repo(ws: &Path) -> Result<bool, String> {
    let run = run_git(
        Some(ws),
        &["rev-parse", "--show-toplevel"],
        LOCAL_TIMEOUT,
        None,
    )?;
    if !run.success {
        return Ok(false);
    }
    // The workspace itself must be the top of the repository, not a folder inside a larger one.
    let top = std::fs::canonicalize(run.stdout.trim());
    Ok(top.is_ok() && top.ok() == std::fs::canonicalize(ws).ok())
}

fn remote_url(ws: &Path, push: bool) -> Result<Option<String>, String> {
    let mut args = vec!["remote", "get-url"];
    if push {
        args.push("--push");
    }
    args.push("origin");
    let run = run_git(Some(ws), &args, LOCAL_TIMEOUT, None)?;
    let url = run.stdout.trim();
    Ok((run.success && !url.is_empty()).then(|| url.to_owned()))
}

fn conflicted_files(ws: &Path) -> Vec<String> {
    git_ok(ws, &["diff", "--name-only", "--diff-filter=U", "-z"])
        .map(|out| {
            out.split('\0')
                .filter(|p| !p.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

static LAST_SOURCE: AtomicU8 = AtomicU8::new(0);

fn remember_source(source: GitAuthSource) {
    let code = match source {
        GitAuthSource::Native => 0,
        GitAuthSource::GhCli => 1,
        GitAuthSource::GithubOauth => 2,
        GitAuthSource::None => 3,
    };
    LAST_SOURCE.store(code, Ordering::Relaxed);
}

/// The credentials the last successful pull or push used; `Native` before any.
fn last_source() -> GitAuthSource {
    match LAST_SOURCE.load(Ordering::Relaxed) {
        1 => GitAuthSource::GhCli,
        2 => GitAuthSource::GithubOauth,
        3 => GitAuthSource::None,
        _ => GitAuthSource::Native,
    }
}

fn parse_header(header: &str, status: &mut GitRepoStatus) {
    if let Some(branch) = header
        .strip_prefix("No commits yet on ")
        .or_else(|| header.strip_prefix("Initial commit on "))
    {
        status.branch = Some(branch.to_owned());
        return;
    }
    if header.starts_with("HEAD (no branch)") {
        return;
    }
    let (names, tracking) = header.split_once(" [").unwrap_or((header, ""));
    status.branch = names.split("...").next().map(str::to_owned);
    for part in tracking.trim_end_matches(']').split(", ") {
        if let Some(n) = part.strip_prefix("ahead ") {
            status.ahead = n.parse().unwrap_or_default();
        } else if let Some(n) = part.strip_prefix("behind ") {
            status.behind = n.parse().unwrap_or_default();
        }
    }
}

/// Parses `git status --porcelain=v1 -b -z`.
fn parse_status(out: &str) -> GitRepoStatus {
    let mut status = GitRepoStatus {
        is_repo: true,
        branch: None,
        remote_url: None,
        github_repo: None,
        ahead: 0,
        behind: 0,
        staged: Vec::new(),
        modified: Vec::new(),
        untracked: Vec::new(),
        has_conflicts: false,
        conflicted_files: Vec::new(),
        active_auth_source: GitAuthSource::None,
    };
    let mut entries = out.split('\0');
    while let Some(entry) = entries.next() {
        if let Some(header) = entry.strip_prefix("## ") {
            parse_header(header, &mut status);
            continue;
        }
        let (Some(xy), Some(path)) = (entry.get(..2), entry.get(3..)) else {
            continue;
        };
        let mut chars = xy.chars();
        let (x, y) = (chars.next().unwrap_or(' '), chars.next().unwrap_or(' '));
        // A rename or copy is followed by its original path.
        if matches!(x, 'R' | 'C') || matches!(y, 'R' | 'C') {
            entries.next();
        }
        let path = path.to_owned();
        if xy == "??" {
            status.untracked.push(path);
        } else if x == 'U' || y == 'U' || (x == y && matches!(x, 'A' | 'D')) {
            status.conflicted_files.push(path);
        } else {
            if x != ' ' {
                status.staged.push(path.clone());
            }
            if y != ' ' {
                status.modified.push(path);
            }
        }
    }
    status.has_conflicts = !status.conflicted_files.is_empty();
    status
}

pub fn status(ws: &Path) -> Result<GitRepoStatus, String> {
    if !is_repo(ws)? {
        let mut empty = parse_status("");
        empty.is_repo = false;
        return Ok(empty);
    }
    let mut status = parse_status(&git_ok(ws, &["status", "--porcelain=v1", "-b", "-z"])?);
    if let Some(url) = remote_url(ws, false)? {
        status.github_repo = github_repo(&url);
        status.remote_url = Some(strip_credentials(&url));
        status.active_auth_source = last_source();
    }
    Ok(status)
}

pub fn init(ws: &Path) -> Result<GitRepoStatus, String> {
    if !is_repo(ws)? {
        git_ok(ws, &["init"])?;
    }
    status(ws)
}

pub fn commit(ws: &Path, message: &str) -> Result<GitCommitResult, String> {
    let message = message.trim();
    if message.is_empty() {
        return Err("commit message is empty".into());
    }
    if !is_repo(ws)? {
        return Err("not a Git repository".into());
    }
    git_ok(ws, &["add", "-A", "--", "."])?;
    let staged = git_ok(ws, &["diff", "--cached", "--name-only", "-z"])?;
    let files = staged.split('\0').filter(|p| !p.is_empty()).count();
    if files == 0 {
        return Err("nothing to commit".into());
    }
    git_ok(ws, &["commit", "-m", message, "--"])?;
    let log = git_ok(ws, &["log", "-1", "--format=%H%n%s"])?;
    let mut lines = log.lines();
    Ok(GitCommitResult {
        sha: lines.next().unwrap_or_default().to_owned(),
        summary: lines.next().unwrap_or_default().to_owned(),
        files_committed: u32::try_from(files).unwrap_or(u32::MAX),
    })
}

// ---------------------------------------------------------------- history and branches

/// True once the repository has a first commit.
fn has_head(ws: &Path) -> Result<bool, String> {
    Ok(run_git(
        Some(ws),
        &["rev-parse", "--verify", "-q", "HEAD"],
        LOCAL_TIMEOUT,
        None,
    )?
    .success)
}

/// The latest `limit` commits of the current branch, newest first; empty before the first commit.
pub fn history(ws: &Path, limit: u32) -> Result<Vec<GitLogEntry>, String> {
    if !is_repo(ws)? || !has_head(ws)? {
        return Ok(Vec::new());
    }
    let count = format!("-n{}", limit.clamp(1, 500));
    let out = git_ok(ws, &["log", &count, "--format=%H%x1f%an%x1f%at%x1f%s%x1e"])?;
    Ok(out
        .split('\x1e')
        .filter_map(|record| {
            let mut fields = record.trim_start_matches('\n').split('\x1f');
            let sha = fields.next().filter(|s| !s.is_empty())?.to_owned();
            let author = fields.next()?.to_owned();
            let timestamp = fields.next()?.parse().ok()?;
            let summary = fields.next()?.trim_end().to_owned();
            Some(GitLogEntry {
                sha,
                summary,
                author,
                timestamp,
            })
        })
        .collect())
}

/// The local branches, sorted by name.
pub fn branches(ws: &Path) -> Result<Vec<GitBranchInfo>, String> {
    if !is_repo(ws)? {
        return Ok(Vec::new());
    }
    let out = git_ok(
        ws,
        &[
            "for-each-ref",
            "--format=%(HEAD)%00%(refname:short)",
            "refs/heads",
        ],
    )?;
    Ok(out
        .lines()
        .filter_map(|line| {
            let (head, name) = line.split_once('\0')?;
            Some(GitBranchInfo {
                name: name.to_owned(),
                current: head == "*",
            })
        })
        .collect())
}

/// Switches to the local branch `name`, or creates it from HEAD when `create`. Switching to an existing
/// branch refuses while files have changes, so uncommitted work never moves onto another branch.
pub fn switch_branch(ws: &Path, name: &str, create: bool) -> Result<GitRepoStatus, String> {
    let name = name.trim();
    // A leading dash would be read as an option; check-ref-format rejects the other invalid names.
    if name.is_empty() || name.starts_with('-') {
        return Err("invalid branch name".into());
    }
    let current = status(ws)?;
    if !current.is_repo {
        return Err("not a Git repository".into());
    }
    let exists = branches(ws)?.iter().any(|b| b.name == name);
    if create {
        if exists {
            return Err(format!("a branch named {name} already exists"));
        }
        if !run_git(
            Some(ws),
            &["check-ref-format", "--branch", name],
            LOCAL_TIMEOUT,
            None,
        )?
        .success
        {
            return Err("invalid branch name".into());
        }
    } else if !exists {
        return Err(format!("no local branch named {name}"));
    }
    if !create
        && (current.has_conflicts
            || !current.staged.is_empty()
            || !current.modified.is_empty()
            || !current.untracked.is_empty())
    {
        return Err("Commit your changes before switching branches".into());
    }
    if create {
        git_ok(ws, &["switch", "-c", name])?;
    } else {
        git_ok(ws, &["switch", name])?;
    }
    status(ws)
}

// ---------------------------------------------------------------- pull, push, abort

fn classify(run: &Run) -> GitSyncErrorKind {
    if run.timed_out {
        return GitSyncErrorKind::Timeout;
    }
    let text = format!("{}\n{}", run.stdout, run.stderr).to_lowercase();
    let has = |needles: &[&str]| needles.iter().any(|n| text.contains(n));
    if has(&[
        "authentication failed",
        "could not read username",
        "could not read password",
        "permission denied (publickey",
        "terminal prompts disabled",
        "invalid username or password",
        "repository not found",
        "returned error: 401",
        "returned error: 403",
        "http 401",
        "http 403",
        "the requested url returned error: 40",
    ]) {
        GitSyncErrorKind::AuthRequired
    } else if has(&[
        "non-fast-forward",
        "not possible to fast-forward",
        "[rejected]",
        "fetch first",
        "divergent branches",
        "have diverged",
    ]) {
        GitSyncErrorKind::NonFastForward
    } else if has(&["conflict", "could not apply"]) {
        GitSyncErrorKind::Conflict
    } else if has(&[
        "no such remote",
        "does not appear to be a git repository",
        "no configured push destination",
    ]) {
        GitSyncErrorKind::NoRemote
    } else if has(&[
        "could not resolve host",
        "network is unreachable",
        "connection timed out",
        "failed to connect",
        "connection refused",
        "unable to access",
    ]) {
        GitSyncErrorKind::Offline
    } else {
        GitSyncErrorKind::Other
    }
}

fn combined(run: &Run) -> String {
    let text = format!("{}\n{}", run.stdout.trim(), run.stderr.trim());
    truncate(redact(text.trim(), &[]))
}

fn failure(
    op: &str,
    source: GitAuthSource,
    kind: GitSyncErrorKind,
    message: String,
    conflicted_files: Vec<String>,
) -> GitSyncResult {
    GitSyncResult {
        operation: op.into(),
        ok: false,
        auth_source: source,
        error: Some(GitSyncError {
            kind,
            message: truncate(redact(&message, &[])),
            conflicted_files,
        }),
        output: String::new(),
    }
}

/// A token from `gh auth token`, when `gh` is installed and signed in.
fn gh_token() -> Option<Zeroizing<String>> {
    let gh = find_program("gh")?;
    let run = run(&gh, &["auth".into(), "token".into()], &[], GH_TOKEN_TIMEOUT).ok()?;
    let token = Zeroizing::new(run.stdout.trim().to_owned());
    (run.success && !token.is_empty()).then_some(token)
}

fn needs_next_tier(run: &Run) -> bool {
    !run.success && classify(run) == GitSyncErrorKind::AuthRequired
}

/// `args` against `origin`, climbing the credential tiers on an authentication failure.
fn network(
    ws: &Path,
    store: &dyn TokenStore,
    op: &str,
    args: &[&str],
    push: bool,
) -> Result<GitSyncResult, String> {
    if !is_repo(ws)? {
        return Ok(failure(
            op,
            GitAuthSource::None,
            GitSyncErrorKind::Other,
            "not a Git repository".into(),
            vec![],
        ));
    }
    let Some(url) = remote_url(ws, push)? else {
        return Ok(failure(
            op,
            GitAuthSource::None,
            GitSyncErrorKind::NoRemote,
            "this repository has no remote named origin".into(),
            vec![],
        ));
    };
    let mut attempt = (
        GitAuthSource::Native,
        run_git(Some(ws), args, NETWORK_TIMEOUT, None)?,
    );
    if needs_next_tier(&attempt.1) && github_token_allowed(&url) {
        let askpass =
            AskpassDir::create().map_err(|e| format!("could not prepare credentials: {e}"))?;
        if let Some(token) = gh_token() {
            let cred = Cred {
                askpass: &askpass,
                token: &token,
            };
            attempt = (
                GitAuthSource::GhCli,
                run_git(Some(ws), args, NETWORK_TIMEOUT, Some(&cred))?,
            );
        }
        if needs_next_tier(&attempt.1)
            && let Ok(Some(stored)) = store.load()
        {
            let cred = Cred {
                askpass: &askpass,
                token: &stored.token,
            };
            attempt = (
                GitAuthSource::GithubOauth,
                run_git(Some(ws), args, NETWORK_TIMEOUT, Some(&cred))?,
            );
        }
    }
    let (source, run) = attempt;
    if run.success {
        remember_source(source);
        return Ok(GitSyncResult {
            operation: op.into(),
            ok: true,
            auth_source: source,
            error: None,
            output: combined(&run),
        });
    }
    let mut kind = classify(&run);
    let conflicts = if op == "pull" {
        conflicted_files(ws)
    } else {
        Vec::new()
    };
    if !conflicts.is_empty() {
        kind = GitSyncErrorKind::Conflict;
    }
    let message = match kind {
        GitSyncErrorKind::Timeout => "git timed out".to_owned(),
        _ => combined(&run),
    };
    let source = if kind == GitSyncErrorKind::AuthRequired {
        GitAuthSource::None
    } else {
        source
    };
    Ok(failure(op, source, kind, message, conflicts))
}

pub fn pull(
    ws: &Path,
    strategy: GitPullStrategy,
    store: &dyn TokenStore,
) -> Result<GitSyncResult, String> {
    let flag = match strategy {
        GitPullStrategy::FfOnly => "--ff-only",
        GitPullStrategy::Rebase => "--rebase",
    };
    network(ws, store, "pull", &["pull", flag], false)
}

pub fn push(ws: &Path, store: &dyn TokenStore) -> Result<GitSyncResult, String> {
    let has_upstream = run_git(
        Some(ws),
        &["rev-parse", "--abbrev-ref", "@{u}"],
        LOCAL_TIMEOUT,
        None,
    )
    .is_ok_and(|r| r.success);
    let args: &[&str] = if has_upstream {
        &["push"]
    } else {
        &["push", "-u", "origin", "HEAD"]
    };
    network(ws, store, "push", args, true)
}

fn git_path_exists(ws: &Path, name: &str) -> bool {
    git_ok(ws, &["rev-parse", "--git-path", name]).is_ok_and(|p| ws.join(p.trim()).exists())
}

/// Abandons a rebase or merge that stopped on conflicts.
pub fn abort_sync(ws: &Path) -> Result<GitSyncResult, String> {
    let sub = if git_path_exists(ws, "rebase-merge") || git_path_exists(ws, "rebase-apply") {
        "rebase"
    } else if git_path_exists(ws, "MERGE_HEAD") {
        "merge"
    } else {
        return Ok(GitSyncResult {
            operation: "abort".into(),
            ok: true,
            auth_source: GitAuthSource::None,
            error: None,
            output: "Nothing to abort.".into(),
        });
    };
    let run = run_git(Some(ws), &[sub, "--abort"], LOCAL_TIMEOUT, None)?;
    if run.success {
        return Ok(GitSyncResult {
            operation: "abort".into(),
            ok: true,
            auth_source: GitAuthSource::None,
            error: None,
            output: combined(&run),
        });
    }
    Ok(failure(
        "abort",
        GitAuthSource::None,
        classify(&run),
        combined(&run),
        conflicted_files(ws),
    ))
}

// ---------------------------------------------------------------- sign-in state and Doctor

fn global_config(key: &str) -> Option<String> {
    let run = run_git(
        None,
        &["config", "--global", "--get", key],
        LOCAL_TIMEOUT,
        None,
    )
    .ok()?;
    let value = run.stdout.trim();
    (run.success && !value.is_empty()).then(|| value.to_owned())
}

fn gh_logged_in(gh: &Path) -> bool {
    run(
        gh,
        &["auth".into(), "status".into()],
        &[],
        GH_STATUS_TIMEOUT,
    )
    .is_ok_and(|r| r.success)
}

/// Sign-in state for the settings screen. Reads the secure store and runs `gh auth status`, both read-only.
pub fn github_auth_state(store: &dyn TokenStore) -> GitHubAuthState {
    let stored = store.load().ok().flatten();
    let gh = find_program("gh");
    let gh_ok = gh.as_deref().is_some_and(gh_logged_in);
    let (source, username) = match (&stored, gh_ok) {
        (Some(s), _) => (GitAuthSource::GithubOauth, Some(s.login.clone())),
        (None, true) => (GitAuthSource::GhCli, None),
        (None, false) => (GitAuthSource::None, None),
    };
    GitHubAuthState {
        connected: source != GitAuthSource::None,
        source,
        username,
        oauth_configured: !oauth_client_id().is_empty(),
        gh_available: gh.is_some(),
        git_user_name: global_config("user.name"),
        git_user_email: global_config("user.email"),
    }
}

/// Doctor check for Git sync; it never touches the secure store (see [`git_sync_doctor_check_with`]).
pub fn git_sync_doctor_check() -> DoctorCheck {
    doctor_check(None)
}

/// Like [`git_sync_doctor_check`], and also reports whether a GitHub sign-in is stored.
pub fn git_sync_doctor_check_with(store: &dyn TokenStore) -> DoctorCheck {
    doctor_check(Some(store))
}

fn doctor_check(store: Option<&dyn TokenStore>) -> DoctorCheck {
    let version = find_program("git")
        .and_then(|git| run(&git, &["--version".into()], &[], LOCAL_TIMEOUT).ok())
        .filter(|r| r.success)
        .map(|r| r.stdout.trim().to_owned());
    let has_name = global_config("user.name").is_some();
    let has_email = global_config("user.email").is_some();
    let mut auth = Vec::new();
    if find_program("gh").is_some_and(|gh| gh_logged_in(&gh)) {
        auth.push("gh CLI");
    }
    if store.is_some_and(|s| matches!(s.load(), Ok(Some(_)))) {
        auth.push("GitHub sign-in");
    }
    if std::env::var_os("SSH_AUTH_SOCK").is_some_and(|v| !v.is_empty()) {
        auth.push("SSH agent");
    }
    let ready = version.is_some() && has_name && has_email && !auth.is_empty();
    let present = |ok: bool| if ok { "set" } else { "missing" };
    let detail = format!(
        "user.name {}, user.email {}; auth: {}",
        present(has_name),
        present(has_email),
        if auth.is_empty() {
            "none found".to_owned()
        } else {
            auth.join(", ")
        }
    );
    DoctorCheck {
        id: "git_sync".into(),
        title: version.unwrap_or_else(|| "git not found".into()),
        detail,
        badge: if ready { "Verified" } else { "Needs attention" }.into(),
        severity: if ready { CheckSeverity::Ok } else { CheckSeverity::Warning },
        language: None,
        requires: None,
        remediation_cmd: (!has_name || !has_email)
            .then(|| "git config --global user.name \"Your Name\" && git config --global user.email you@example.com".into()),
        fix_steps: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::auth::StoredToken;
    use std::sync::atomic::AtomicUsize;

    type TestResult = Result<(), Box<dyn std::error::Error>>;

    /// A store that is empty and counts how often it is asked.
    #[derive(Default)]
    struct EmptyStore(AtomicUsize);

    impl TokenStore for EmptyStore {
        fn load(&self) -> Result<Option<StoredToken>, String> {
            self.0.fetch_add(1, Ordering::Relaxed);
            Ok(None)
        }
        fn save(&self, _: &str, _: &str) -> Result<(), String> {
            Ok(())
        }
        fn delete(&self) -> Result<(), String> {
            Ok(())
        }
    }

    /// Plain `git` for test setup, isolated from the user's configuration.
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

    fn configure(dir: &Path) -> TestResult {
        tgit(dir, &["config", "user.name", "Test"])?;
        tgit(dir, &["config", "user.email", "test@example.com"])?;
        tgit(dir, &["config", "commit.gpgsign", "false"])?;
        Ok(())
    }

    fn new_repo(dir: &Path) -> TestResult {
        std::fs::create_dir_all(dir)?;
        tgit(dir, &["init"])?;
        tgit(dir, &["symbolic-ref", "HEAD", "refs/heads/main"])?;
        configure(dir)
    }

    fn bare_remote(root: &Path) -> Result<PathBuf, Box<dyn std::error::Error>> {
        let bare = root.join("remote.git");
        std::fs::create_dir_all(&bare)?;
        tgit(&bare, &["init", "--bare"])?;
        tgit(&bare, &["symbolic-ref", "HEAD", "refs/heads/main"])?;
        Ok(bare)
    }

    /// Two working copies of one bare remote, `a` holding the first commit.
    fn pair(root: &Path) -> Result<(PathBuf, PathBuf), Box<dyn std::error::Error>> {
        let bare = bare_remote(root)?;
        let (a, b) = (root.join("a"), root.join("b"));
        new_repo(&a)?;
        tgit(&a, &["remote", "add", "origin", &bare.to_string_lossy()])?;
        std::fs::write(a.join("notes.txt"), "one\n")?;
        commit(&a, "first")?;
        let store = EmptyStore::default();
        assert!(push(&a, &store)?.ok);
        tgit(root, &["clone", &bare.to_string_lossy(), "b"])?;
        configure(&b)?;
        Ok((a, b))
    }

    #[test]
    fn parses_porcelain_status() {
        let out = "## main...origin/main [ahead 2, behind 1]\0A  new.txt\0 M edit.txt\0\
                   R  renamed.txt\0old.txt\0UU both.txt\0?? loose.txt\0";
        let s = parse_status(out);
        assert_eq!(
            (s.branch.as_deref(), s.ahead, s.behind),
            (Some("main"), 2, 1)
        );
        assert_eq!(s.staged, ["new.txt", "renamed.txt"]);
        assert_eq!(s.modified, ["edit.txt"]);
        assert_eq!(s.untracked, ["loose.txt"]);
        assert_eq!(s.conflicted_files, ["both.txt"]);
        assert!(s.has_conflicts);
        assert_eq!(
            parse_status("## No commits yet on trunk\0")
                .branch
                .as_deref(),
            Some("trunk")
        );
        assert_eq!(parse_status("## HEAD (no branch)\0").branch, None);
    }

    #[test]
    fn status_of_a_folder_and_a_repo() -> TestResult {
        let dir = tempfile::tempdir()?;
        let ws = dir.path().join("ws");
        std::fs::create_dir(&ws)?;
        assert!(!status(&ws)?.is_repo);
        let inited = init(&ws)?;
        assert!(inited.is_repo && inited.remote_url.is_none());
        std::fs::write(ws.join("a.txt"), "x")?;
        assert_eq!(status(&ws)?.untracked, ["a.txt"]);
        Ok(())
    }

    #[test]
    fn history_branches_and_switch() -> TestResult {
        let dir = tempfile::tempdir()?;
        let ws = dir.path().join("ws");
        new_repo(&ws)?;
        assert!(history(&ws, 10)?.is_empty());

        std::fs::write(ws.join("a.md"), "one\n")?;
        commit(&ws, "first")?;
        std::fs::write(ws.join("a.md"), "two\n")?;
        commit(&ws, "second | with a pipe")?;
        let log = history(&ws, 10)?;
        let summaries: Vec<_> = log.iter().map(|e| e.summary.as_str()).collect();
        assert_eq!(summaries, ["second | with a pipe", "first"]);
        assert_eq!(log[0].author, "Test");
        assert!(log[0].timestamp > 0);
        assert_eq!(history(&ws, 1)?.len(), 1);

        assert!(switch_branch(&ws, "--force", true).is_err());
        assert!(switch_branch(&ws, "bad..name", true).is_err());
        assert!(switch_branch(&ws, "missing", false).is_err());
        assert_eq!(
            switch_branch(&ws, "feature", true)?.branch.as_deref(),
            Some("feature")
        );
        let names: Vec<_> = branches(&ws)?
            .into_iter()
            .map(|b| (b.name, b.current))
            .collect();
        assert_eq!(
            names,
            [("feature".to_owned(), true), ("main".to_owned(), false)]
        );

        std::fs::write(ws.join("a.md"), "dirty\n")?;
        assert!(switch_branch(&ws, "main", false).is_err());
        commit(&ws, "on feature")?;
        assert_eq!(
            switch_branch(&ws, "main", false)?.branch.as_deref(),
            Some("main")
        );
        assert_eq!(std::fs::read_to_string(ws.join("a.md"))?, "two\n");
        Ok(())
    }

    #[test]
    fn commit_push_and_pull_across_two_clones() -> TestResult {
        let dir = tempfile::tempdir()?;
        let (a, b) = pair(dir.path())?;
        let store = EmptyStore::default();

        let pulled = pull(&b, GitPullStrategy::FfOnly, &store)?;
        assert!(pulled.ok, "{pulled:?}");
        assert_eq!(std::fs::read_to_string(b.join("notes.txt"))?, "one\n");

        std::fs::write(b.join("notes.txt"), "one\ntwo\n")?;
        let done = commit(&b, "second")?;
        assert_eq!((done.summary.as_str(), done.files_committed), ("second", 1));
        assert_eq!(status(&b)?.ahead, 1);
        assert!(push(&b, &store)?.ok);
        assert_eq!(status(&b)?.ahead, 0);

        let pulled = pull(&a, GitPullStrategy::Rebase, &store)?;
        assert!(pulled.ok, "{pulled:?}");
        assert_eq!(pulled.auth_source, GitAuthSource::Native);
        assert_eq!(std::fs::read_to_string(a.join("notes.txt"))?, "one\ntwo\n");
        assert_eq!(
            commit(&a, "empty").err().as_deref(),
            Some("nothing to commit")
        );
        // A local remote is not GitHub, so no stored token was ever read.
        assert_eq!(store.0.load(Ordering::Relaxed), 0);
        Ok(())
    }

    #[test]
    fn conflicts_are_reported_and_aborted() -> TestResult {
        let dir = tempfile::tempdir()?;
        let (a, b) = pair(dir.path())?;
        let store = EmptyStore::default();
        std::fs::write(b.join("notes.txt"), "from b\n")?;
        commit(&b, "b edit")?;
        assert!(push(&b, &store)?.ok);
        std::fs::write(a.join("notes.txt"), "from a\n")?;
        commit(&a, "a edit")?;

        let diverged = pull(&a, GitPullStrategy::FfOnly, &store)?;
        assert_eq!(
            diverged.error.map(|e| e.kind),
            Some(GitSyncErrorKind::NonFastForward)
        );
        let rejected = push(&a, &store)?;
        assert_eq!(
            rejected.error.map(|e| e.kind),
            Some(GitSyncErrorKind::NonFastForward)
        );

        let conflicted = pull(&a, GitPullStrategy::Rebase, &store)?;
        let error = conflicted.error.ok_or("expected a conflict")?;
        assert_eq!(error.kind, GitSyncErrorKind::Conflict);
        assert_eq!(error.conflicted_files, ["notes.txt"]);
        let during = status(&a)?;
        assert!(during.has_conflicts && during.conflicted_files == ["notes.txt"]);

        let aborted = abort_sync(&a)?;
        assert!(aborted.ok, "{aborted:?}");
        let after = status(&a)?;
        assert!(!after.has_conflicts && after.modified.is_empty() && after.ahead == 1);
        assert_eq!(std::fs::read_to_string(a.join("notes.txt"))?, "from a\n");
        assert_eq!(abort_sync(&a)?.output, "Nothing to abort.");
        Ok(())
    }

    #[test]
    fn option_like_names_stay_data() -> TestResult {
        let dir = tempfile::tempdir()?;
        let ws = dir.path().join("ws");
        new_repo(&ws)?;
        std::fs::write(ws.join("--force"), "x")?;
        std::fs::write(ws.join("-n"), "y")?;
        let done = commit(&ws, "--amend")?;
        assert_eq!(
            (done.summary.as_str(), done.files_committed),
            ("--amend", 2)
        );
        let files = tgit(&ws, &["ls-files"])?;
        assert!(files.contains("--force") && files.contains("-n"));
        Ok(())
    }

    #[test]
    fn missing_remote_and_non_repo_are_in_band() -> TestResult {
        let dir = tempfile::tempdir()?;
        let ws = dir.path().join("ws");
        std::fs::create_dir(&ws)?;
        let store = EmptyStore::default();
        assert_eq!(
            push(&ws, &store)?.error.map(|e| e.message),
            Some("not a Git repository".into())
        );
        new_repo(&ws)?;
        let result = pull(&ws, GitPullStrategy::FfOnly, &store)?;
        assert_eq!(
            result.error.map(|e| e.kind),
            Some(GitSyncErrorKind::NoRemote)
        );
        Ok(())
    }

    #[test]
    fn errors_map_to_kinds() {
        let run = |stderr: &str| Run {
            success: false,
            timed_out: false,
            stdout: String::new(),
            stderr: stderr.into(),
        };
        let kind = |s: &str| classify(&run(s));
        assert_eq!(
            kind("fatal: Authentication failed for 'https://github.com/o/r/'"),
            GitSyncErrorKind::AuthRequired
        );
        assert_eq!(
            kind("fatal: could not read Username for 'https://github.com'"),
            GitSyncErrorKind::AuthRequired
        );
        assert_eq!(
            kind(
                "fatal: unable to access 'https://github.com/': The requested URL returned error: 403"
            ),
            GitSyncErrorKind::AuthRequired
        );
        assert_eq!(
            kind("fatal: unable to access 'https://x/': Could not resolve host: x"),
            GitSyncErrorKind::Offline
        );
        assert_eq!(
            kind("! [rejected] main -> main (fetch first)"),
            GitSyncErrorKind::NonFastForward
        );
        assert_eq!(
            kind("CONFLICT (content): Merge conflict in a.txt"),
            GitSyncErrorKind::Conflict
        );
        assert_eq!(
            classify(&Run {
                timed_out: true,
                ..run("")
            }),
            GitSyncErrorKind::Timeout
        );
    }

    #[test]
    fn a_timeout_kills_the_whole_group() -> TestResult {
        let started = Instant::now();
        let sh = Path::new("/bin/sh");
        let result = run(
            sh,
            &["-c".into(), "sleep 30 & wait".into()],
            &[],
            Duration::from_millis(300),
        )?;
        assert!(result.timed_out && !result.success);
        assert!(started.elapsed() < Duration::from_secs(5));
        Ok(())
    }

    #[test]
    fn child_path_is_enriched_without_touching_the_process() {
        let before = std::env::var_os("PATH");
        let path = enriched_path();
        let dirs: Vec<_> = std::env::split_paths(&path).collect();
        assert!(dirs.contains(&PathBuf::from("/opt/homebrew/bin")));
        assert_eq!(
            dirs.iter()
                .filter(|d| d.as_path() == Path::new("/usr/local/bin"))
                .count(),
            1
        );
        assert_eq!(std::env::var_os("PATH"), before);
    }

    #[test]
    fn doctor_check_never_errors() {
        let check = git_sync_doctor_check();
        assert_eq!(check.id, "git_sync");
        assert!(matches!(
            check.severity,
            CheckSeverity::Ok | CheckSeverity::Warning
        ));
    }
}
