//! A running Jupyter kernel: the process plus its ZeroMQ shell, iopub and control sockets.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use bytes::Bytes;
use hmac::{Hmac, Mac};
use kernbook_core::{ExecutionEvent, KernelStatus, MimeBundle, StreamKind, VariableInfo};
use serde_json::{Value, json};
use sha2::Sha256;
use tokio::process::{Child, Command};
use tokio::sync::Mutex;
use tokio::time::timeout;
use zeromq::prelude::*;
use zeromq::{DealerSocket, SubSocket, ZmqMessage};

use crate::spawner::Pause;
use crate::{Error, Result, evcxr::ConnectionInfo, rich_output, variables};

const DELIMITER: &[u8] = b"<IDS|MSG>";
const START_TIMEOUT: Duration = Duration::from_secs(30);
/// How long to keep reading after the kernel reports idle, for output it flushes late.
const IDLE_GRACE: Duration = Duration::from_millis(150);

/// A kernel reply decoded from the wire.
struct Reply {
    msg_type: String,
    parent_id: String,
    content: Value,
}

fn sign(key: &str, parts: &[&[u8]]) -> Result<String> {
    let mut mac =
        Hmac::<Sha256>::new_from_slice(key.as_bytes()).map_err(|e| Error::Kernel(e.to_string()))?;
    for part in parts {
        mac.update(part);
    }
    Ok(mac
        .finalize()
        .into_bytes()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/// Builds a signed message of `msg_type` and returns it with its `msg_id`.
fn encode(
    key: &str,
    session: &str,
    msg_type: &str,
    content: &Value,
) -> Result<(String, ZmqMessage)> {
    let msg_id = uuid::Uuid::new_v4().to_string();
    let date = time::OffsetDateTime::now_utc()
        .format(&time::format_description::well_known::Rfc3339)
        .map_err(|e| Error::Kernel(e.to_string()))?;
    let header = json!({
        "msg_id": msg_id,
        "session": session,
        "username": "kernbook",
        "date": date,
        "msg_type": msg_type,
        "version": "5.3",
    });
    let parts = [
        header.to_string(),
        "{}".to_string(),
        "{}".to_string(),
        content.to_string(),
    ];
    let signature = sign(key, &parts.each_ref().map(|p| p.as_bytes()))?;

    let mut frames = vec![Bytes::from_static(DELIMITER), Bytes::from(signature)];
    frames.extend(parts.into_iter().map(Bytes::from));
    let message = ZmqMessage::try_from(frames).map_err(|e| Error::Kernel(e.to_string()))?;
    Ok((msg_id, message))
}

/// Parses a message and checks its signature.
fn decode(key: &str, message: ZmqMessage) -> Result<Reply> {
    let bad = || Error::Kernel("malformed kernel message".into());
    let frames = message.into_vec();
    let start = frames
        .iter()
        .position(|f| f.as_ref() == DELIMITER)
        .ok_or_else(bad)?;
    let [signature, header, parent, metadata, content] =
        frames.get(start + 1..start + 6).ok_or_else(bad)?
    else {
        return Err(bad());
    };
    let expected = sign(key, &[header, parent, metadata, content])?;
    if expected.as_bytes() != signature.as_ref() {
        return Err(Error::Kernel("kernel message has a bad signature".into()));
    }
    let header: Value = serde_json::from_slice(header)?;
    let parent: Value = serde_json::from_slice(parent)?;
    Ok(Reply {
        msg_type: header["msg_type"].as_str().unwrap_or_default().to_string(),
        parent_id: parent["msg_id"].as_str().unwrap_or_default().to_string(),
        content: serde_json::from_slice(content)?,
    })
}

/// Sockets used by `execute`; one lock serialises executions.
struct Io {
    shell: DealerSocket,
    iopub: SubSocket,
}

pub struct Session {
    /// Kernelspec directory name, e.g. `rust`.
    pub name: String,
    key: String,
    id: String,
    interrupt_by_signal: bool,
    /// Set by `interrupt` and `stop`, cleared when a run starts.
    ended_by_us: AtomicBool,
    connection_file: PathBuf,
    /// Process id of the kernel, also the id of its process group (see `start`).
    pid: Option<u32>,
    /// The kernel process has been waited for, so its id may be reused and must not be signalled.
    reaped: AtomicBool,
    child: Mutex<Child>,
    io: Arc<Mutex<Io>>,
    control: Mutex<DealerSocket>,
}

impl Session {
    /// Launches the kernelspec `spec` (the content of a `kernel.json`), with `env` added to the kernel's environment, and waits until it answers `kernel_info_request`.
    pub async fn start(name: &str, spec: Value, env: &[(&str, &str)]) -> Result<Self> {
        let argv: Vec<String> = spec["argv"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default();
        let Some((program, args)) = argv.split_first() else {
            return Err(Error::Kernel(format!("kernelspec '{name}' has no argv")));
        };

        let key = uuid::Uuid::new_v4().to_string();
        let conn = ConnectionInfo::local(key.clone())?;
        let connection_file =
            std::env::temp_dir().join(format!("kernbook-{}.json", uuid::Uuid::new_v4()));
        write_private(&connection_file, &serde_json::to_vec(&conn)?)?;

        let file_arg = connection_file.to_string_lossy();
        let started = crate::toolpath::command(program)
            .args(
                args.iter()
                    .map(|a| a.replace("{connection_file}", &file_arg)),
            )
            .envs(
                spec["env"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .filter_map(|(k, v)| Some((k.as_str(), v.as_str()?))),
            )
            .envs(env.iter().copied())
            .stdin(Stdio::null())
            // Its own process group: the kernel, and the worker EvCxR runs cells in, can be killed together.
            .process_group(0)
            .kill_on_drop(true)
            .spawn()
            .map_err(Error::from);
        let connected = match started {
            Ok(child) => {
                Self::connect(name, key, &conn, &spec, connection_file.clone(), child).await
            }
            Err(e) => Err(e),
        };
        if connected.is_err() {
            std::fs::remove_file(&connection_file).unwrap_or_default();
        }
        connected
    }

    async fn connect(
        name: &str,
        key: String,
        conn: &ConnectionInfo,
        spec: &Value,
        connection_file: PathBuf,
        mut child: Child,
    ) -> Result<Self> {
        // Armed until the kernel is up: a start that fails or is cancelled takes the whole process group down.
        let mut group = KillGroupOnDrop(child.id());
        let id = uuid::Uuid::new_v4().to_string();
        let endpoint = |port: u16| format!("tcp://{}:{port}", conn.ip);
        let mut shell = DealerSocket::new();
        let mut iopub = SubSocket::new();
        let mut control = DealerSocket::new();

        let ready = async {
            shell.connect(&endpoint(conn.shell_port)).await?;
            iopub.connect(&endpoint(conn.iopub_port)).await?;
            iopub.subscribe("").await?;
            control.connect(&endpoint(conn.control_port)).await?;

            let (request_id, request) = encode(&key, &id, "kernel_info_request", &json!({}))?;
            shell.send(request).await?;
            loop {
                if decode(&key, shell.recv().await?)?.parent_id == request_id {
                    return Ok::<(), Error>(());
                }
            }
        };
        tokio::select! {
            r = timeout(START_TIMEOUT, ready) => {
                r.map_err(|_| Error::Kernel(format!("kernel '{name}' did not start within 30 s")))??;
            }
            status = child.wait() => {
                // The kernel is gone and waited for: its id must not be signalled.
                group.0 = None;
                return Err(Error::Kernel(format!("kernel '{name}' exited during startup ({})", status?)));
            }
        }

        group.0 = None;
        Ok(Self {
            name: name.to_string(),
            key,
            id,
            interrupt_by_signal: spec["interrupt_mode"].as_str() != Some("message"),
            ended_by_us: AtomicBool::new(false),
            connection_file,
            pid: child.id(),
            reaped: AtomicBool::new(false),
            child: Mutex::new(child),
            io: Arc::new(Mutex::new(Io { shell, iopub })),
            control: Mutex::new(control),
        })
    }

    pub async fn is_alive(&self) -> bool {
        match self.child.lock().await.try_wait() {
            Ok(None) => true,
            Ok(Some(_)) => {
                self.reaped.store(true, Ordering::Relaxed);
                false
            }
            Err(_) => false,
        }
    }

    /// A cell is running: the execution lock is taken.
    pub fn is_busy(&self) -> bool {
        self.io.try_lock().is_err()
    }

    /// Holds off new cells for as long as the returned guard lives. `None` while a cell is running.
    pub fn try_pause(&self) -> Option<Pause> {
        self.io.clone().try_lock_owned().ok().map(Pause::new)
    }

    /// Runs `code` as the kernel's own housekeeping, outside its history and without reporting its output.
    /// Returns the error the cell raised, if any.
    pub async fn execute_quiet(&self, code: &str) -> Result<Option<String>> {
        let mut failure = None;
        self.run(self.io.lock().await, code, false, |event| {
            if let ExecutionEvent::Error { ename, evalue, .. } = event {
                failure = Some(format!("{ename}: {evalue}"));
            }
        })
        .await?;
        Ok(failure)
    }

    /// Runs `code` and reports each kernel output through `on_event`, ending with `Completed`.
    pub async fn execute(&self, code: &str, on_event: impl FnMut(ExecutionEvent)) -> Result<()> {
        self.run(self.io.lock().await, code, true, on_event).await
    }

    /// The user's variables, read from the kernel without counting as a run: the kernel's history is left alone.
    /// Python lists names, types and a short `repr`; Rust lists names and types, never values.
    /// Empty while a cell is running: the listing never queues behind it or interrupts it.
    pub async fn variables(&self) -> Result<Vec<VariableInfo>> {
        let rust = self.name == "rust";
        if !rust && !self.name.starts_with("python") {
            return Ok(Vec::new());
        }
        let Ok(io) = self.io.try_lock() else {
            return Ok(Vec::new());
        };
        let (mut stdout, mut outputs, mut failure) =
            (String::new(), Vec::<MimeBundle>::new(), None);
        let code = if rust {
            ":vars"
        } else {
            variables::PYTHON_PROBE
        };
        self.run(io, code, false, |event| match event {
            ExecutionEvent::Stream {
                stream: StreamKind::Stdout,
                text,
            } => stdout.push_str(&text),
            ExecutionEvent::DisplayData { data } | ExecutionEvent::ExecuteResult { data, .. } => {
                outputs.push(data);
            }
            ExecutionEvent::Error { ename, evalue, .. } => {
                failure = Some(format!("{ename}: {evalue}"))
            }
            _ => {}
        })
        .await?;
        if let Some(reason) = failure {
            return Err(Error::Kernel(format!("could not list variables: {reason}")));
        }
        if rust {
            Ok(variables::parse_evcxr(&outputs))
        } else {
            variables::parse_python(&stdout)
        }
    }

    async fn run(
        &self,
        mut io: tokio::sync::MutexGuard<'_, Io>,
        code: &str,
        store_history: bool,
        mut on_event: impl FnMut(ExecutionEvent),
    ) -> Result<()> {
        let started = Instant::now();
        self.ended_by_us.store(false, Ordering::Relaxed);
        // EvCxR reports a panic as plain stderr text; it is gathered here and reported as an error.
        let rust = self.name == "rust";
        let (mut panic, mut held_blank) = (None::<String>, String::new());
        let mut idle = false;
        let mut errored = false;
        let (request_id, request) = encode(
            &self.key,
            &self.id,
            "execute_request",
            &json!({
                "code": code,
                "silent": false,
                "store_history": store_history,
                "user_expressions": {},
                "allow_stdin": false,
                "stop_on_error": true,
            }),
        )?;
        io.shell.send(request).await?;

        loop {
            // Once idle, keep reading briefly: a kernel can flush stderr just after it reports idle.
            let wait = if idle {
                IDLE_GRACE
            } else {
                Duration::from_millis(500)
            };
            let raw = match timeout(wait, io.iopub.recv()).await {
                Ok(raw) => raw?,
                Err(_) if idle => break,
                Err(_) if self.is_alive().await => continue,
                Err(_) => return Err(Error::Kernel("kernel exited while running the cell".into())),
            };
            // Messages from other requests or with a bad signature are not ours.
            let Ok(reply) = decode(&self.key, raw) else {
                continue;
            };
            if reply.parent_id != request_id {
                continue;
            }
            let c = &reply.content;
            match reply.msg_type.as_str() {
                "status" => match c["execution_state"].as_str() {
                    Some("busy") => on_event(ExecutionEvent::Status {
                        status: KernelStatus::Busy,
                    }),
                    Some("starting") => on_event(ExecutionEvent::Status {
                        status: KernelStatus::Starting,
                    }),
                    Some("idle") => idle = true,
                    _ => {}
                },
                "stream" => {
                    let text = c["text"].as_str().unwrap_or_default().to_string();
                    if c["name"] != "stderr" {
                        on_event(ExecutionEvent::Stream {
                            stream: StreamKind::Stdout,
                            text,
                        });
                    } else if let Some(captured) = panic.as_mut() {
                        captured.push_str(&text);
                    } else if rust && text.contains("panicked at") {
                        panic = Some(text);
                        held_blank.clear();
                    } else if rust && text.trim().is_empty() {
                        held_blank.push_str(&text);
                    } else {
                        let text = std::mem::take(&mut held_blank) + &text;
                        on_event(ExecutionEvent::Stream {
                            stream: StreamKind::Stderr,
                            text,
                        });
                    }
                }
                "execute_result" => {
                    let data = serde_json::from_value(c["data"].clone()).unwrap_or_default();
                    let data = rich_output::forward(data, &mut on_event);
                    on_event(ExecutionEvent::ExecuteResult {
                        execution_count: c["execution_count"].as_u64().unwrap_or_default() as usize,
                        data,
                    });
                }
                "display_data" => {
                    let mut data: MimeBundle =
                        serde_json::from_value(c["data"].clone()).unwrap_or_default();
                    if self.name == "gonb" {
                        for value in data.values_mut() {
                            if let Some(text) = value.as_str() {
                                *value = strip_cell_counters(text).into();
                            }
                        }
                    }
                    let rest = rich_output::forward(data, &mut on_event);
                    if !rest.is_empty() {
                        on_event(ExecutionEvent::DisplayData { data: rest });
                    }
                }
                "error" => {
                    errored = true;
                    let ename = c["ename"].as_str().unwrap_or_default();
                    let evalue = c["evalue"].as_str().unwrap_or_default();
                    let (ename, evalue) = if self.ended_by_us.load(Ordering::Relaxed) {
                        interrupted_error(ename, evalue)
                    } else {
                        (ename.to_string(), evalue.to_string())
                    };
                    on_event(ExecutionEvent::Error {
                        ename,
                        evalue,
                        traceback: serde_json::from_value(c["traceback"].clone())
                            .unwrap_or_default(),
                    });
                }
                _ => {}
            }
        }

        if let Some(text) = panic {
            on_event(panic_error(&text));
        }
        // Deno ends an interrupted cell with a plain idle and no error message; report it like Python does.
        if self.name == "deno" && !errored && self.ended_by_us.load(Ordering::Relaxed) {
            on_event(ExecutionEvent::Error {
                ename: "KeyboardInterrupt".into(),
                evalue: String::new(),
                traceback: Vec::new(),
            });
        }
        on_event(ExecutionEvent::Status {
            status: KernelStatus::Idle,
        });

        // Drain the execute_reply so the shell queue does not grow.
        let drain = async {
            while let Ok(raw) = io.shell.recv().await {
                if decode(&self.key, raw).is_ok_and(|r| r.parent_id == request_id) {
                    break;
                }
            }
        };
        timeout(Duration::from_secs(5), drain)
            .await
            .unwrap_or_default();

        on_event(ExecutionEvent::Completed {
            duration_ms: started.elapsed().as_millis(),
        });
        Ok(())
    }

    /// Interrupts the running cell, by control message or SIGINT depending on the kernelspec.
    /// A cell that ends because of this call is reported as interrupted, not as a crash.
    pub async fn interrupt(&self) -> Result<()> {
        let pid = self
            .child
            .lock()
            .await
            .id()
            .ok_or_else(|| Error::Kernel("kernel is not running".into()))?;
        self.ended_by_us.store(true, Ordering::Relaxed);
        if self.interrupt_by_signal {
            if !send_sigint(&["-INT", &pid.to_string()], "kill").await? {
                return Err(Error::Kernel("could not signal the kernel".into()));
            }
            return Ok(());
        }
        // EvCxR runs cells in a worker process. Asking by message makes it SIGKILL that worker and
        // print a Homebrew hint; a SIGINT to the worker ends the cell with the kernel left running.
        if self.name == "rust" && send_sigint(&["-INT", "-P", &pid.to_string()], "pkill").await? {
            return Ok(());
        }
        let (_, request) = encode(&self.key, &self.id, "interrupt_request", &json!({}))?;
        let mut control = self.control.lock().await;
        control.send(request).await?;
        // The interrupt_reply carries nothing we need; read it so the queue stays empty.
        let _ = timeout(Duration::from_secs(2), control.recv()).await;
        Ok(())
    }

    /// Asks the kernel to shut down, then kills it if it does not exit within two seconds.
    pub async fn stop(&self) {
        self.ended_by_us.store(true, Ordering::Relaxed);
        let helpers = self.pid.map(descendants).unwrap_or_default();
        if let Ok((_, request)) = encode(
            &self.key,
            &self.id,
            "shutdown_request",
            &json!({"restart": false}),
        ) {
            // Bounded: a kernel that no longer reads its control socket is killed below anyway.
            let _ = timeout(Duration::from_secs(2), async {
                self.control.lock().await.send(request).await
            })
            .await;
        }
        let mut child = self.child.lock().await;
        if timeout(Duration::from_secs(2), child.wait()).await.is_err() {
            self.kill_group();
            child.kill().await.unwrap_or_default();
        }
        self.reaped.store(true, Ordering::Relaxed);
        // Helpers in their own process groups outlive a kernel that exits by itself.
        kill_targets(helpers.iter().map(u32::to_string));
        std::fs::remove_file(&self.connection_file).unwrap_or_default();
    }
}

impl Session {
    /// SIGKILLs the kernel's process group: the kernel and the worker EvCxR runs cells in. Killing only the
    /// kernel would leave a busy worker running on its own. Does nothing once the kernel has been waited for,
    /// as its id may belong to another process by then.
    /// Memory and CPU of the kernel and its helper processes, read with `ps`; `None` once it has exited.
    pub fn usage(&self) -> Option<ProcessUsage> {
        let pid = self.pid.filter(|_| !self.reaped.load(Ordering::Relaxed))?;
        let mut pids = descendants(pid);
        pids.push(pid);
        process_usage(&pids)
    }

    pub fn kill_group(&self) {
        if let Some(pid) = self.pid.filter(|_| !self.reaped.load(Ordering::Relaxed)) {
            kill_process_group(pid);
        }
    }
}

/// What a kernel costs right now: resident memory and CPU, summed over its processes.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct ProcessUsage {
    pub rss_bytes: u64,
    /// Percent of one core, as `ps` reports it (above 100 on several cores).
    pub cpu_percent: f32,
}

/// Sums `ps -o rss=,%cpu=` over `pids`; `None` when none of them is running.
fn process_usage(pids: &[u32]) -> Option<ProcessUsage> {
    let list = pids
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let out = std::process::Command::new("ps")
        .args(["-o", "rss=,%cpu=", "-p", &list])
        .output()
        .ok()?;
    parse_usage(&String::from_utf8_lossy(&out.stdout))
}

/// Reads `ps` lines of `<rss KiB> <cpu %>`; a decimal comma (some locales) is accepted.
fn parse_usage(text: &str) -> Option<ProcessUsage> {
    let mut usage: Option<ProcessUsage> = None;
    for line in text.lines() {
        let mut fields = line.split_whitespace();
        let (Some(rss), Some(cpu)) = (fields.next(), fields.next()) else {
            continue;
        };
        let (Ok(rss_kib), Ok(cpu)) = (rss.parse::<u64>(), cpu.replace(',', ".").parse::<f32>())
        else {
            continue;
        };
        let total = usage.get_or_insert(ProcessUsage {
            rss_bytes: 0,
            cpu_percent: 0.0,
        });
        total.rss_bytes += rss_kib * 1024;
        total.cpu_percent += cpu;
    }
    usage
}

/// Every descendant of `pid`, from one `ps` listing. Some kernels start helpers in their own process
/// groups (`gonb` starts `gopls`), which a group kill does not reach.
pub(crate) fn descendants(pid: u32) -> Vec<u32> {
    let Ok(out) = std::process::Command::new("ps")
        .args(["-axo", "pid=,ppid="])
        .output()
    else {
        return Vec::new();
    };
    let table: Vec<(u32, u32)> = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            Some((fields.next()?.parse().ok()?, fields.next()?.parse().ok()?))
        })
        .collect();
    let mut found = vec![pid];
    let mut next = 0;
    while let Some(&parent) = found.get(next) {
        found.extend(table.iter().filter(|(_, p)| *p == parent).map(|(c, _)| *c));
        next += 1;
    }
    found.split_off(1)
}

/// SIGKILLs `targets`: pids, or `-pgid` for a whole process group.
fn kill_targets(targets: impl IntoIterator<Item = String>) {
    let targets: Vec<String> = targets.into_iter().collect();
    if targets.is_empty() {
        return;
    }
    if let Err(e) = std::process::Command::new("kill")
        .args(["-KILL", "--"])
        .args(targets)
        .stderr(Stdio::null())
        .status()
    {
        tracing::warn!("could not kill the kernel's processes: {e}");
    }
}

/// SIGKILLs the process group `pid` leads, and the descendants found before that, which may have left it.
fn kill_process_group(pid: u32) {
    let helpers = descendants(pid);
    kill_targets(std::iter::once(format!("-{pid}")).chain(helpers.iter().map(u32::to_string)));
}

/// Kills the process group of a kernel that is still starting if the start fails or is dropped. It is
/// declared after the `Child`, so it runs first, while the kernel has not been waited for yet.
struct KillGroupOnDrop(Option<u32>);

impl Drop for KillGroupOnDrop {
    fn drop(&mut self) {
        if let Some(pid) = self.0 {
            kill_process_group(pid);
        }
    }
}

/// Runs `program args` (a signalling tool) and reports whether it found a process to signal.
async fn send_sigint(args: &[&str], program: &str) -> Result<bool> {
    Ok(Command::new(program).args(args).status().await?.success())
}

/// Removes gonb's `Cell[N]: ` execution counters from its error listings; kernbook shows no counters.
fn strip_cell_counters(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("Cell[") {
        out.push_str(&rest[..at]);
        let after = &rest[at + 5..];
        let digits = after.bytes().take_while(u8::is_ascii_digit).count();
        if digits > 0 && after[digits..].starts_with("]: ") {
            rest = &after[digits + 3..];
        } else {
            out.push_str("Cell[");
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

/// The error EvCxR reports when its worker process is ended from outside, re-labelled as an interrupt.
/// Other errors, and any error not caused by an interrupt or a stop, are returned unchanged.
fn interrupted_error(ename: &str, evalue: &str) -> (String, String) {
    if evalue.starts_with("Subprocess terminated") {
        (
            "KeyboardInterrupt".into(),
            "Execution interrupted. The Rust kernel restarted its worker, so variables from earlier cells are gone.".into(),
        )
    } else if evalue == "signal: interrupt" {
        // gonb reports a cell killed by SIGINT as a generic ERROR.
        ("KeyboardInterrupt".into(), "Execution interrupted.".into())
    } else {
        (ename.into(), evalue.into())
    }
}

/// Turns the stderr text of a Rust panic into an error: the message, then the location and backtrace as the traceback.
fn panic_error(text: &str) -> ExecutionEvent {
    let lines: Vec<String> = text.lines().map(str::to_string).collect();
    let message = lines
        .iter()
        .skip_while(|l| !l.contains("panicked at"))
        .skip(1)
        .take_while(|l| !l.starts_with("stack backtrace:") && !l.starts_with("note:"))
        .map(String::as_str)
        .collect::<Vec<_>>()
        .join(" ");
    ExecutionEvent::Error {
        ename: "panic".into(),
        evalue: message,
        traceback: lines.into_iter().filter(|l| !l.is_empty()).collect(),
    }
}

/// Writes the connection file readable by the current user only: it holds the signing key.
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?
        .write_all(bytes)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn strips_gonb_cell_counters_only() {
        assert_eq!(
            strip_cell_counters("<b>Cell[12]: Line 1 bad</b> Cell[x]: kept Cell[3] kept"),
            "<b>Line 1 bad</b> Cell[x]: kept Cell[3] kept"
        );
    }

    #[test]
    fn usage_sums_every_process_and_skips_noise() {
        let usage = parse_usage("  2048  1.5\n  1024 0,5\nheader\n\n");
        assert_eq!(usage.map(|u| u.rss_bytes), Some(3072 * 1024));
        assert!(usage.is_some_and(|u| (u.cpu_percent - 2.0).abs() < f32::EPSILON));
        assert_eq!(parse_usage(""), None);
    }

    #[test]
    fn usage_of_this_process_is_read_from_ps() {
        let usage = process_usage(&[std::process::id()]);
        assert!(usage.is_some_and(|u| u.rss_bytes > 0), "{usage:?}");
    }

    #[test]
    fn signed_message_roundtrips_and_rejects_a_wrong_key() {
        let (id, message) =
            encode("secret", "s", "execute_request", &json!({"code": "1"})).unwrap();
        let reply = decode("secret", message.clone()).unwrap();
        assert_eq!(reply.msg_type, "execute_request");
        assert_eq!(reply.content["code"], "1");
        assert!(!id.is_empty());
        assert!(decode("other", message).is_err());
    }

    /// Needs `ipykernel` registered as the `python3` kernelspec; run with `--ignored`.
    #[tokio::test]
    #[ignore = "needs a Python Jupyter kernel"]
    async fn lists_the_python_kernel_variables_without_counting_as_a_run() {
        let spec = crate::kernels::KernelSearch::new().spec("python3").unwrap();
        let session = Session::start("python3", spec, &[]).await.unwrap();
        let mut events = Vec::new();
        session
            .execute(
                "import os\nfrom os import path\nx = 5\ns = 'hi' * 100\ndef f(): pass\nclass C: pass\n",
                |e| events.push(e),
            )
            .await
            .unwrap();

        let vars = session.variables().await.unwrap();
        let got: Vec<_> = vars
            .iter()
            .map(|v| (v.name.as_str(), v.var_type.as_str()))
            .collect();
        assert_eq!(
            got,
            [("x", "int"), ("s", "str"), ("f", "function"), ("C", "type")]
        );
        assert_eq!(vars[0].value_preview, "5");
        assert_eq!(vars[1].value_preview.chars().count(), 120);

        // The probe left no trace: the next cell is still number 2 and no helper is visible.
        events.clear();
        session.execute("x", |e| events.push(e)).await.unwrap();
        assert!(events.iter().any(|e| matches!(
            e,
            ExecutionEvent::ExecuteResult {
                execution_count: 2,
                ..
            }
        )));
        assert_eq!(session.variables().await.unwrap().len(), 4);
        session.stop().await;
    }

    /// Needs `evcxr_jupyter` registered as the `rust` kernelspec; run with `--ignored`.
    #[tokio::test]
    #[ignore = "needs a Rust Jupyter kernel"]
    async fn lists_the_rust_kernel_variables_without_their_values() {
        let spec = crate::kernels::KernelSearch::new().spec("rust").unwrap();
        let session = Session::start("rust", spec, &[]).await.unwrap();
        assert!(session.variables().await.unwrap().is_empty());
        session
            .execute(
                "let answer = 42; let names = vec![\"a\".to_string()];",
                |_| {},
            )
            .await
            .unwrap();
        let vars = session.variables().await.unwrap();
        let got: Vec<_> = vars
            .iter()
            .map(|v| (v.name.as_str(), v.var_type.as_str()))
            .collect();
        assert_eq!(got.len(), 2, "{got:?}");
        assert!(got.contains(&("answer", "i32")), "{got:?}");
        assert!(
            got.iter().any(|(n, t)| *n == "names" && t.contains("Vec")),
            "{got:?}"
        );
        assert!(vars.iter().all(|v| v.value_preview.is_empty()));
        session.stop().await;
    }

    /// Needs `evcxr_jupyter` registered as the `rust` kernelspec; run with `--ignored`.
    #[tokio::test]
    #[ignore = "needs a Rust Jupyter kernel"]
    async fn runs_and_interrupts_cells_on_the_rust_kernel() {
        let spec = crate::kernels::KernelSearch::new().spec("rust").unwrap();
        let session = Session::start("rust", spec, &[]).await.unwrap();
        let mut events = Vec::new();
        session.execute("1 + 1", |e| events.push(e)).await.unwrap();
        assert!(events.iter().any(|e| matches!(
            e,
            ExecutionEvent::ExecuteResult { data, .. } if data["text/plain"] == "2"
        )));

        // An interrupt must end a cell that would otherwise run for a minute.
        let started = Instant::now();
        let interrupter = async {
            tokio::time::sleep(Duration::from_secs(2)).await;
            // Listing variables must not queue behind the running cell.
            let listed = timeout(Duration::from_secs(1), session.variables()).await;
            assert!(listed.is_ok_and(|v| v.unwrap().is_empty()));
            session.interrupt().await
        };
        events.clear();
        let sleeper = session.execute(
            "std::thread::sleep(std::time::Duration::from_secs(60));",
            |e| events.push(e),
        );
        let (executed, interrupted) = tokio::join!(sleeper, interrupter);
        executed.unwrap();
        interrupted.unwrap();
        assert!(started.elapsed() < Duration::from_secs(30));
        // The cell is reported as interrupted, without the Homebrew hint, and the kernel is still up.
        assert!(events.iter().any(|e| matches!(
            e,
            ExecutionEvent::Error { ename, evalue, .. }
                if ename == "KeyboardInterrupt" && !evalue.contains("Homebrew")
        )));
        assert!(session.is_alive().await);
        let mut after = Vec::new();
        session.execute("1 + 1", |e| after.push(e)).await.unwrap();
        assert!(
            after
                .iter()
                .any(|e| matches!(e, ExecutionEvent::ExecuteResult { .. }))
        );
        session.stop().await;
    }

    const PANIC_TEXT: &str = "\nthread '<unnamed>' (7) panicked at src/lib.rs:114:2:\nindex out of bounds: the len is 0 but the index is 3\nstack backtrace:\n   0: __rustc::rust_begin_unwind\n   3: ctx::run_user_code_2::{closure#0}\n   6: <evcxr::runtime::Runtime>::run_loop\nnote: Some details are omitted.\n";

    #[test]
    fn a_rust_panic_becomes_an_error_with_its_backtrace() {
        let ExecutionEvent::Error {
            ename,
            evalue,
            traceback,
        } = panic_error(PANIC_TEXT)
        else {
            panic!("expected an error event");
        };
        assert_eq!(ename, "panic");
        assert_eq!(
            evalue,
            "index out of bounds: the len is 0 but the index is 3"
        );
        assert!(traceback[0].contains("panicked at src/lib.rs:114:2"));
        assert_eq!(traceback.len(), 7);
    }

    #[test]
    fn a_worker_ended_by_an_interrupt_is_reported_as_one() {
        let hint = "Subprocess terminated with signal 9. This is known to happen when evcxr is installed via a Homebrew shell";
        let (ename, evalue) = interrupted_error("Error", hint);
        assert_eq!(ename, "KeyboardInterrupt");
        assert!(!evalue.contains("Homebrew"));
        // Python's own interrupt and ordinary compile errors are left as they are.
        let python = interrupted_error("KeyboardInterrupt", "");
        assert_eq!(python, ("KeyboardInterrupt".into(), String::new()));
        let compile = interrupted_error("Error", "cannot find value `x`");
        assert_eq!(compile, ("Error".into(), "cannot find value `x`".into()));
    }

    /// A start that is dropped before the kernel answers must not leave the kernel's children behind.
    #[tokio::test]
    async fn a_cancelled_start_kills_the_whole_process_group() {
        let dir = tempfile::tempdir().unwrap();
        let pidfile = dir.path().join("child.pid");
        // A "kernel" that never answers, with a child of its own like EvCxR's worker.
        let script = format!("sleep 300 & echo $! > '{}'; wait", pidfile.display());
        let spec = json!({"argv": ["sh", "-c", script]});
        let started = timeout(
            Duration::from_millis(1500),
            Session::start("fake", spec, &[]),
        )
        .await;
        assert!(started.is_err(), "the fake kernel never answers");

        let child: u32 = std::fs::read_to_string(&pidfile)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        let alive = || {
            std::process::Command::new("kill")
                .args(["-0", &child.to_string()])
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|s| s.success())
        };
        for _ in 0..30 {
            if !alive() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let _ = std::process::Command::new("kill")
            .args(["-KILL", &child.to_string()])
            .status();
        panic!("the kernel's child survived a cancelled start");
    }

    /// Needs `evcxr_jupyter` registered as the `rust` kernelspec; run with `--ignored`.
    #[tokio::test]
    #[ignore = "needs a Rust Jupyter kernel"]
    async fn rust_panics_fail_the_cell_and_eprintln_reaches_stderr() {
        let spec = crate::kernels::KernelSearch::new().spec("rust").unwrap();
        let session = Session::start("rust", spec, &[]).await.unwrap();
        let mut events = Vec::new();
        session
            .execute("let v: Vec<i32> = vec![]; v[3]", |e| events.push(e))
            .await
            .unwrap();
        assert!(events.iter().any(|e| matches!(
            e,
            ExecutionEvent::Error { ename, evalue, .. }
                if ename == "panic" && evalue.contains("index out of bounds")
        )));
        assert!(!events.iter().any(|e| matches!(
            e,
            ExecutionEvent::Stream {
                stream: StreamKind::Stderr,
                ..
            }
        )));

        events.clear();
        session
            .execute("println!(\"out\"); eprintln!(\"err\");", |e| events.push(e))
            .await
            .unwrap();
        assert!(events.iter().any(|e| matches!(
            e,
            ExecutionEvent::Stream { stream: StreamKind::Stderr, text } if text == "err\n"
        )));
        session.stop().await;
    }

    /// Needs `ipykernel` registered as the `python3` kernelspec; run with `--ignored`.
    #[tokio::test]
    #[ignore = "needs a Python Jupyter kernel"]
    async fn a_python_interrupt_keeps_the_kernel_and_its_variables() {
        let spec = crate::kernels::KernelSearch::new().spec("python3").unwrap();
        let session = Session::start("python3", spec, &[]).await.unwrap();
        session.execute("keep = 7", |_| {}).await.unwrap();
        let mut events = Vec::new();
        let sleeper = session.execute("import time; time.sleep(60)", |e| events.push(e));
        let interrupter = async {
            tokio::time::sleep(Duration::from_secs(2)).await;
            session.interrupt().await
        };
        let (executed, interrupted) = tokio::join!(sleeper, interrupter);
        executed.unwrap();
        interrupted.unwrap();
        assert!(events.iter().any(|e| matches!(
            e,
            ExecutionEvent::Error { ename, .. } if ename == "KeyboardInterrupt"
        )));
        assert!(session.is_alive().await);
        let mut after = Vec::new();
        session.execute("keep", |e| after.push(e)).await.unwrap();
        assert!(after.iter().any(|e| matches!(
            e,
            ExecutionEvent::ExecuteResult { data, .. } if data["text/plain"] == "7"
        )));
        session.stop().await;
    }
}
