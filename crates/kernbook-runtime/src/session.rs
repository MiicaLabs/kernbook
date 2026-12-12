//! A running Jupyter kernel: the process plus its ZeroMQ shell, iopub and control sockets.

use std::path::{Path, PathBuf};
use std::process::Stdio;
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

use crate::{Error, Result, evcxr::ConnectionInfo, variables};

const DELIMITER: &[u8] = b"<IDS|MSG>";
const START_TIMEOUT: Duration = Duration::from_secs(30);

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
    connection_file: PathBuf,
    child: Mutex<Child>,
    io: Mutex<Io>,
    control: Mutex<DealerSocket>,
}

impl Session {
    /// Launches the kernelspec in `spec_dir`, with `env` added to the kernel's environment, and waits until it answers `kernel_info_request`.
    pub async fn start(name: &str, spec_dir: &Path, env: &[(&str, &str)]) -> Result<Self> {
        let spec: Value = serde_json::from_slice(&std::fs::read(spec_dir.join("kernel.json"))?)?;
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
            .envs(env.iter().copied())
            .stdin(Stdio::null())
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
                return Err(Error::Kernel(format!("kernel '{name}' exited during startup ({})", status?)));
            }
        }

        Ok(Self {
            name: name.to_string(),
            key,
            id,
            interrupt_by_signal: spec["interrupt_mode"].as_str() != Some("message"),
            connection_file,
            child: Mutex::new(child),
            io: Mutex::new(Io { shell, iopub }),
            control: Mutex::new(control),
        })
    }

    pub async fn is_alive(&self) -> bool {
        matches!(self.child.lock().await.try_wait(), Ok(None))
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
            let raw = match timeout(Duration::from_millis(500), io.iopub.recv()).await {
                Ok(raw) => raw?,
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
                    Some("idle") => {
                        on_event(ExecutionEvent::Status {
                            status: KernelStatus::Idle,
                        });
                        break;
                    }
                    _ => {}
                },
                "stream" => on_event(ExecutionEvent::Stream {
                    stream: if c["name"] == "stderr" {
                        StreamKind::Stderr
                    } else {
                        StreamKind::Stdout
                    },
                    text: c["text"].as_str().unwrap_or_default().to_string(),
                }),
                "execute_result" => on_event(ExecutionEvent::ExecuteResult {
                    execution_count: c["execution_count"].as_u64().unwrap_or_default() as usize,
                    data: serde_json::from_value(c["data"].clone()).unwrap_or_default(),
                }),
                "display_data" => on_event(ExecutionEvent::DisplayData {
                    data: serde_json::from_value(c["data"].clone()).unwrap_or_default(),
                }),
                "error" => on_event(ExecutionEvent::Error {
                    ename: c["ename"].as_str().unwrap_or_default().to_string(),
                    evalue: c["evalue"].as_str().unwrap_or_default().to_string(),
                    traceback: serde_json::from_value(c["traceback"].clone()).unwrap_or_default(),
                }),
                _ => {}
            }
        }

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
    pub async fn interrupt(&self) -> Result<()> {
        if self.interrupt_by_signal {
            let pid = self
                .child
                .lock()
                .await
                .id()
                .ok_or_else(|| Error::Kernel("kernel is not running".into()))?;
            let status = Command::new("kill")
                .args(["-INT", &pid.to_string()])
                .status()
                .await?;
            if !status.success() {
                return Err(Error::Kernel("could not signal the kernel".into()));
            }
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
        if let Ok((_, request)) = encode(
            &self.key,
            &self.id,
            "shutdown_request",
            &json!({"restart": false}),
        ) {
            self.control
                .lock()
                .await
                .send(request)
                .await
                .unwrap_or_default();
        }
        let mut child = self.child.lock().await;
        if timeout(Duration::from_secs(2), child.wait()).await.is_err() {
            child.kill().await.unwrap_or_default();
        }
        std::fs::remove_file(&self.connection_file).unwrap_or_default();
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
        let spec = crate::kernels::spec_dir(&crate::kernels::search_dirs(), "python3").unwrap();
        let session = Session::start("python3", &spec, &[]).await.unwrap();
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
        let spec = crate::kernels::spec_dir(&crate::kernels::search_dirs(), "rust").unwrap();
        let session = Session::start("rust", &spec, &[]).await.unwrap();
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
        let spec = crate::kernels::spec_dir(&crate::kernels::search_dirs(), "rust").unwrap();
        let session = Session::start("rust", &spec, &[]).await.unwrap();
        let mut events = Vec::new();
        session.execute("1 + 1", |e| events.push(e)).await.unwrap();
        assert!(events.iter().any(|e| matches!(
            e,
            ExecutionEvent::ExecuteResult { data, .. } if data["text/plain"] == "2"
        )));

        // An interrupt must end a cell that would otherwise run for a minute.
        let started = Instant::now();
        let sleeper = session.execute(
            "std::thread::sleep(std::time::Duration::from_secs(60));",
            |_| {},
        );
        let interrupter = async {
            tokio::time::sleep(Duration::from_secs(2)).await;
            // Listing variables must not queue behind the running cell.
            let listed = timeout(Duration::from_secs(1), session.variables()).await;
            assert!(listed.is_ok_and(|v| v.unwrap().is_empty()));
            session.interrupt().await
        };
        let (executed, interrupted) = tokio::join!(sleeper, interrupter);
        executed.unwrap();
        interrupted.unwrap();
        assert!(started.elapsed() < Duration::from_secs(30));
        session.stop().await;
    }
}
