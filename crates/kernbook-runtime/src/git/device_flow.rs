//! GitHub Device Flow (RFC 8628). Each poll makes at most one token request, so no call blocks for long.
//! Device codes and tokens are zeroized and never appear in a message returned to the UI.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Deserialize;
use zeroize::Zeroizing;

use super::auth::{TokenStore, redact};
use super::types::{GitHubDeviceFlowChallenge, GitHubDeviceFlowPoll, GitHubDeviceFlowStatus};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const SLOW_DOWN_STEP: Duration = Duration::from_secs(5);
const SCOPE: &str = "repo";
const DEVICE_GRANT: &str = "urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code";

/// The OAuth app client id compiled into the build; empty when the Device Flow is not set up.
pub fn oauth_client_id() -> &'static str {
    option_env!("KERNBOOK_GITHUB_CLIENT_ID")
        .unwrap_or("")
        .trim_ascii()
}

/// Endpoints and client id of the flow; tests point the bases at a loopback server.
#[derive(Debug, Clone)]
pub struct DeviceFlowConfig {
    pub client_id: String,
    pub oauth_base: String,
    pub api_base: String,
    /// Tests only: allow `http://` bases and a verification URI outside `https://github.com/`.
    pub allow_insecure: bool,
}

impl DeviceFlowConfig {
    pub fn github() -> Self {
        Self {
            client_id: oauth_client_id().to_owned(),
            oauth_base: "https://github.com".into(),
            api_base: "https://api.github.com".into(),
            allow_insecure: false,
        }
    }

    fn valid_verification_uri(&self, uri: &str) -> bool {
        self.allow_insecure || uri.starts_with("https://github.com/")
    }

    fn agent(&self) -> ureq::Agent {
        ureq::Agent::config_builder()
            .https_only(!self.allow_insecure)
            .http_status_as_error(false)
            .max_redirects(0)
            .timeout_global(Some(REQUEST_TIMEOUT))
            .build()
            .into()
    }
}

struct Flow {
    device_code: Zeroizing<String>,
    interval: Duration,
    next_poll: Instant,
    expires: Instant,
    cancelled: bool,
}

/// The flows in progress, managed as Tauri state. Cheap to clone: clones share the same flows.
#[derive(Clone, Default)]
pub struct DeviceFlowRegistry {
    flows: Arc<Mutex<HashMap<String, Flow>>>,
}

#[derive(Deserialize)]
struct CodeReply {
    device_code: Option<Zeroizing<String>>,
    user_code: Option<String>,
    verification_uri: Option<String>,
    expires_in: Option<u64>,
    interval: Option<u64>,
    error: Option<String>,
}

#[derive(Deserialize)]
struct TokenReply {
    access_token: Option<Zeroizing<String>>,
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Deserialize)]
struct UserReply {
    login: Option<String>,
}

/// Percent-encodes everything but unreserved characters.
fn form_encode(value: &str) -> String {
    value
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// POSTs a form and returns the raw body (zeroized: it may hold the token).
fn post_form(
    cfg: &DeviceFlowConfig,
    path: &str,
    form: &[(&str, &str)],
    secrets: &[&str],
) -> Result<Zeroizing<String>, String> {
    let body = form
        .iter()
        .map(|(k, v)| {
            format!(
                "{k}={}",
                if *k == "grant_type" {
                    (*v).to_owned()
                } else {
                    form_encode(v)
                }
            )
        })
        .collect::<Vec<_>>()
        .join("&");
    let mut response = cfg
        .agent()
        .post(format!("{}{path}", cfg.oauth_base))
        .header("Accept", "application/json")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .send(body)
        .map_err(|e| {
            format!(
                "request to GitHub failed: {}",
                redact(&e.to_string(), secrets)
            )
        })?;
    response
        .body_mut()
        .read_to_string()
        .map(Zeroizing::new)
        .map_err(|e| {
            format!(
                "could not read GitHub's answer: {}",
                redact(&e.to_string(), secrets)
            )
        })
}

/// The login the token belongs to; proves the token works before it is stored.
fn fetch_login(cfg: &DeviceFlowConfig, token: &str) -> Result<String, String> {
    let mut response = cfg
        .agent()
        .get(format!("{}/user", cfg.api_base))
        .header("Authorization", format!("Bearer {token}"))
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", "Kernbook")
        .call()
        .map_err(|e| {
            format!(
                "could not check the token: {}",
                redact(&e.to_string(), &[token])
            )
        })?;
    if !response.status().is_success() {
        return Err(format!(
            "GitHub rejected the new token (HTTP {})",
            response.status().as_u16()
        ));
    }
    let body = response.body_mut().read_to_string().map_err(|e| {
        format!(
            "could not read GitHub's answer: {}",
            redact(&e.to_string(), &[token])
        )
    })?;
    serde_json::from_str::<UserReply>(&body)
        .ok()
        .and_then(|u| u.login)
        .filter(|l| {
            !l.is_empty()
                && l.len() <= 39
                && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        })
        .ok_or_else(|| "GitHub did not return a valid login".to_owned())
}

fn reply(status: GitHubDeviceFlowStatus, interval: Duration) -> GitHubDeviceFlowPoll {
    GitHubDeviceFlowPoll {
        status,
        username: None,
        message: None,
        interval_secs: interval.as_secs(),
    }
}

fn error_reply(message: String, interval: Duration) -> GitHubDeviceFlowPoll {
    GitHubDeviceFlowPoll {
        message: Some(message),
        ..reply(GitHubDeviceFlowStatus::Error, interval)
    }
}

impl DeviceFlowRegistry {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Flow>> {
        self.flows.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Asks GitHub for a device code; any flow in progress is cancelled first.
    pub fn start(&self, cfg: &DeviceFlowConfig) -> Result<GitHubDeviceFlowChallenge, String> {
        if cfg.client_id.is_empty() {
            return Err("oauth_not_configured".into());
        }
        let body = post_form(
            cfg,
            "/login/device/code",
            &[("client_id", &cfg.client_id), ("scope", SCOPE)],
            &[],
        )?;
        let reply: CodeReply =
            serde_json::from_str(&body).map_err(|_| "unexpected answer from GitHub".to_owned())?;
        if let Some(code) = reply.error {
            return Err(format!(
                "GitHub refused the sign-in: {}",
                redact(&code, &[])
            ));
        }
        let (Some(device_code), Some(user_code), Some(uri)) =
            (reply.device_code, reply.user_code, reply.verification_uri)
        else {
            return Err("incomplete answer from GitHub".into());
        };
        if !cfg.valid_verification_uri(&uri) {
            return Err("GitHub returned an unexpected verification address".into());
        }
        let min_interval = if cfg.allow_insecure { 0 } else { 1 };
        let interval = Duration::from_secs(reply.interval.unwrap_or(5).max(min_interval));
        let expires_in = reply.expires_in.unwrap_or(900);
        let flow_id = uuid::Uuid::new_v4().to_string();

        self.cancel_all();
        let now = Instant::now();
        let mut flows = self.lock();
        if flows.len() > 16 {
            flows.retain(|_, f| !f.cancelled);
        }
        flows.insert(
            flow_id.clone(),
            Flow {
                device_code,
                interval,
                next_poll: now,
                expires: now + Duration::from_secs(expires_in),
                cancelled: false,
            },
        );
        Ok(GitHubDeviceFlowChallenge {
            flow_id,
            user_code,
            verification_uri: uri,
            expires_in_secs: expires_in,
            interval_secs: interval.as_secs(),
        })
    }

    pub fn poll(
        &self,
        cfg: &DeviceFlowConfig,
        store: &dyn TokenStore,
        flow_id: &str,
    ) -> GitHubDeviceFlowPoll {
        self.poll_at(cfg, store, flow_id, Instant::now())
    }

    /// [`poll`](Self::poll) with the clock given, so tests need not wait out an interval.
    pub fn poll_at(
        &self,
        cfg: &DeviceFlowConfig,
        store: &dyn TokenStore,
        flow_id: &str,
        now: Instant,
    ) -> GitHubDeviceFlowPoll {
        use GitHubDeviceFlowStatus as S;
        let (device_code, interval) = {
            let mut flows = self.lock();
            let Some(flow) = flows.get_mut(flow_id) else {
                return error_reply("unknown sign-in flow".into(), Duration::ZERO);
            };
            if flow.cancelled {
                return reply(S::Cancelled, flow.interval);
            }
            if now >= flow.expires {
                flows.remove(flow_id);
                return reply(S::Expired, Duration::ZERO);
            }
            if now < flow.next_poll {
                return reply(S::Pending, flow.interval);
            }
            flow.next_poll = now + flow.interval;
            (flow.device_code.clone(), flow.interval)
        };

        let body = match post_form(
            cfg,
            "/login/oauth/access_token",
            &[
                ("client_id", &cfg.client_id),
                ("device_code", &device_code),
                ("grant_type", DEVICE_GRANT),
            ],
            &[&device_code],
        ) {
            Ok(body) => body,
            Err(message) => return error_reply(message, interval),
        };
        let Ok(token_reply) = serde_json::from_str::<TokenReply>(&body) else {
            return error_reply("unexpected answer from GitHub".into(), interval);
        };

        if let Some(token) = token_reply.access_token {
            return self.finish(cfg, store, flow_id, &token, &device_code, interval);
        }
        match token_reply.error.as_deref() {
            Some("authorization_pending") => reply(S::Pending, interval),
            Some("slow_down") => {
                let mut flows = self.lock();
                let Some(flow) = flows.get_mut(flow_id) else {
                    return reply(S::Cancelled, interval);
                };
                flow.interval += SLOW_DOWN_STEP;
                flow.next_poll = now + flow.interval;
                reply(S::Pending, flow.interval)
            }
            Some("expired_token") => {
                self.lock().remove(flow_id);
                reply(S::Expired, Duration::ZERO)
            }
            Some("access_denied") => {
                self.lock().remove(flow_id);
                reply(S::Denied, Duration::ZERO)
            }
            other => {
                let detail = token_reply
                    .error_description
                    .as_deref()
                    .or(other)
                    .unwrap_or("unknown error");
                error_reply(redact(detail, &[&device_code]), interval)
            }
        }
    }

    /// A token arrived: check it, store it, and end the flow.
    fn finish(
        &self,
        cfg: &DeviceFlowConfig,
        store: &dyn TokenStore,
        flow_id: &str,
        token: &Zeroizing<String>,
        device_code: &str,
        interval: Duration,
    ) -> GitHubDeviceFlowPoll {
        use GitHubDeviceFlowStatus as S;
        let secrets = [token.as_str(), device_code];
        let login = match fetch_login(cfg, token) {
            Ok(login) => login,
            Err(message) => return error_reply(redact(&message, &secrets), interval),
        };
        // Cancelled while the request was in flight: the token is dropped unused.
        if self.lock().get(flow_id).is_none_or(|f| f.cancelled) {
            return reply(S::Cancelled, interval);
        }
        if let Err(message) = store.save(&login, token) {
            return error_reply(redact(&message, &secrets), interval);
        }
        self.lock().remove(flow_id);
        GitHubDeviceFlowPoll {
            username: Some(login),
            ..reply(S::Authorized, Duration::ZERO)
        }
    }

    /// Ends one flow and wipes its device code. An unknown id is ignored.
    pub fn cancel(&self, flow_id: &str) {
        if let Some(flow) = self.lock().get_mut(flow_id) {
            flow.cancelled = true;
            flow.device_code = Zeroizing::new(String::new());
        }
    }

    /// Cancels every flow; used when a new flow starts and at shutdown.
    pub fn cancel_all(&self) {
        for flow in self.lock().values_mut() {
            flow.cancelled = true;
            flow.device_code = Zeroizing::new(String::new());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::auth::StoredToken;
    use GitHubDeviceFlowStatus as S;
    use std::collections::VecDeque;
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::{AtomicBool, Ordering};

    const DEVICE_CODE: &str = "dc_0123456789abcdef";
    const TOKEN: &str = "gho_TestTokenValue123";

    /// A loopback HTTP server that answers each path from a queue of `(status, body)`; the last answer repeats.
    struct Mock {
        base: String,
        hits: Arc<Mutex<Vec<String>>>,
        stop: Arc<AtomicBool>,
        addr: std::net::SocketAddr,
    }

    impl Mock {
        fn new(routes: Vec<(&'static str, Vec<(u16, String)>)>) -> std::io::Result<Self> {
            let listener = TcpListener::bind("127.0.0.1:0")?;
            let addr = listener.local_addr()?;
            let hits = Arc::new(Mutex::new(Vec::new()));
            let stop = Arc::new(AtomicBool::new(false));
            let mut queues: HashMap<&str, VecDeque<(u16, String)>> =
                routes.into_iter().map(|(p, r)| (p, r.into())).collect();
            let (hits2, stop2) = (hits.clone(), stop.clone());
            std::thread::spawn(move || {
                for stream in listener.incoming() {
                    if stop2.load(Ordering::Relaxed) {
                        break;
                    }
                    let Ok(mut stream) = stream else { continue };
                    let Some(path) = read_request(&mut stream) else {
                        continue;
                    };
                    hits2
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .push(path.clone());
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
                .unwrap_or_else(|e| e.into_inner())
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

    /// Reads one request and returns its path, consuming the body.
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

    #[derive(Default)]
    struct MemStore(Mutex<Option<(String, String)>>);

    impl TokenStore for MemStore {
        fn load(&self) -> Result<Option<StoredToken>, String> {
            Ok(self
                .0
                .lock()
                .map_err(|e| e.to_string())?
                .clone()
                .map(|(login, t)| StoredToken {
                    login,
                    token: Zeroizing::new(t),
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

    fn code_reply() -> (u16, String) {
        (
            200,
            format!(
                r#"{{"device_code":"{DEVICE_CODE}","user_code":"ABCD-1234","verification_uri":"https://github.com/login/device","expires_in":900,"interval":0}}"#
            ),
        )
    }

    fn error(code: &str) -> (u16, String) {
        (200, format!(r#"{{"error":"{code}"}}"#))
    }

    fn granted() -> (u16, String) {
        (
            200,
            format!(r#"{{"access_token":"{TOKEN}","token_type":"bearer","scope":"repo"}}"#),
        )
    }

    const CODE: &str = "/login/device/code";
    const ACCESS: &str = "/login/oauth/access_token";

    #[test]
    fn pending_then_slow_down_then_authorized() -> Result<(), Box<dyn std::error::Error>> {
        let mock = Mock::new(vec![
            (CODE, vec![code_reply()]),
            (
                ACCESS,
                vec![
                    error("authorization_pending"),
                    error("slow_down"),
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
        // Too early: answered without asking GitHub.
        let early = registry.poll_at(
            &cfg,
            &store,
            &challenge.flow_id,
            t0 + Duration::from_secs(3),
        );
        assert_eq!((early.status, early.interval_secs), (S::Pending, 5));
        assert_eq!(mock.hits(ACCESS), 2);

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
        assert_eq!(mock.hits(ACCESS), 3);
        let stored = store.load()?.ok_or("token not stored")?;
        assert_eq!(
            (stored.login.as_str(), stored.token.as_str()),
            ("octo-cat", TOKEN)
        );
        assert!(!format!("{done:?}").contains(TOKEN));
        Ok(())
    }

    #[test]
    fn denied_and_expired_end_the_flow() -> Result<(), Box<dyn std::error::Error>> {
        for (code, want) in [("access_denied", S::Denied), ("expired_token", S::Expired)] {
            let mock = Mock::new(vec![
                (CODE, vec![code_reply()]),
                (ACCESS, vec![error(code)]),
            ])?;
            let (cfg, store, registry) = (
                mock.config(),
                MemStore::default(),
                DeviceFlowRegistry::default(),
            );
            let id = registry.start(&cfg)?.flow_id;
            assert_eq!(registry.poll(&cfg, &store, &id).status, want);
            assert_eq!(registry.poll(&cfg, &store, &id).status, S::Error);
            assert!(store.load()?.is_none());
        }
        // The clock alone expires a flow, without a request.
        let mock = Mock::new(vec![(CODE, vec![code_reply()])])?;
        let (cfg, store, registry) = (
            mock.config(),
            MemStore::default(),
            DeviceFlowRegistry::default(),
        );
        let id = registry.start(&cfg)?.flow_id;
        let late = registry.poll_at(&cfg, &store, &id, Instant::now() + Duration::from_secs(901));
        assert_eq!(late.status, S::Expired);
        assert_eq!(mock.hits(ACCESS), 0);
        Ok(())
    }

    #[test]
    fn cancel_and_restart_cancel_flows() -> Result<(), Box<dyn std::error::Error>> {
        let mock = Mock::new(vec![
            (CODE, vec![code_reply()]),
            (ACCESS, vec![error("authorization_pending")]),
        ])?;
        let (cfg, store, registry) = (
            mock.config(),
            MemStore::default(),
            DeviceFlowRegistry::default(),
        );
        let first = registry.start(&cfg)?.flow_id;
        let second = registry.start(&cfg)?.flow_id;
        assert_eq!(registry.poll(&cfg, &store, &first).status, S::Cancelled);
        assert_eq!(registry.poll(&cfg, &store, &second).status, S::Pending);
        registry.cancel(&second);
        assert_eq!(registry.poll(&cfg, &store, &second).status, S::Cancelled);
        assert_eq!(mock.hits(ACCESS), 1);
        registry.cancel_all();
        assert!(
            registry
                .lock()
                .values()
                .all(|f| f.cancelled && f.device_code.is_empty())
        );
        Ok(())
    }

    #[test]
    fn secrets_never_reach_error_text() -> Result<(), Box<dyn std::error::Error>> {
        let leaky = (
            200,
            format!(
                r#"{{"error":"bad","error_description":"device {DEVICE_CODE} and {TOKEN} failed"}}"#
            ),
        );
        let mock = Mock::new(vec![
            (CODE, vec![code_reply()]),
            (ACCESS, vec![leaky, granted()]),
            (
                "/user",
                vec![(401, format!(r#"{{"message":"Bad credentials {TOKEN}"}}"#))],
            ),
        ])?;
        let (cfg, store, registry) = (
            mock.config(),
            MemStore::default(),
            DeviceFlowRegistry::default(),
        );
        let id = registry.start(&cfg)?.flow_id;
        let first = registry.poll(&cfg, &store, &id);
        // The token endpoint's own text is scrubbed.
        assert_eq!(first.status, S::Error);
        let second = registry.poll(&cfg, &store, &id);
        assert_eq!(second.status, S::Error, "{second:?}");
        for message in [first.message, second.message].into_iter().flatten() {
            for secret in [DEVICE_CODE, TOKEN, "gho_"] {
                assert!(!message.contains(secret), "{secret} in {message}");
            }
        }
        // A token GitHub rejects is not stored.
        assert!(store.load()?.is_none());
        Ok(())
    }

    #[test]
    fn start_needs_a_client_id_and_a_github_uri() -> Result<(), Box<dyn std::error::Error>> {
        let registry = DeviceFlowRegistry::default();
        let none = DeviceFlowConfig {
            client_id: String::new(),
            ..DeviceFlowConfig::github()
        };
        assert_eq!(
            registry.start(&none).err().as_deref(),
            Some("oauth_not_configured")
        );

        let strict = DeviceFlowConfig {
            allow_insecure: false,
            ..DeviceFlowConfig::github()
        };
        assert!(strict.valid_verification_uri("https://github.com/login/device"));
        for bad in [
            "https://evil.com/login/device",
            "http://github.com/login/device",
            "https://github.com.evil.org/x",
        ] {
            assert!(!strict.valid_verification_uri(bad), "{bad}");
        }
        // The stricter config rejects the mock's http base before any request goes out.
        let mock = Mock::new(vec![(CODE, vec![code_reply()])])?;
        let blocked = DeviceFlowConfig {
            allow_insecure: false,
            client_id: "c".into(),
            ..mock.config()
        };
        assert!(registry.start(&blocked).is_err());
        assert_eq!(mock.hits(CODE), 0);
        Ok(())
    }
}
