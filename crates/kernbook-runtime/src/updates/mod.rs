//! Passive, read-only check for a newer GitHub release. Nothing is downloaded or installed.

mod semver;
pub mod types;

use serde::Deserialize;
use std::time::Duration;
use types::{UpdateCheckResult, UpdateStatus};

pub const LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/MiicaLabs/kernbook/releases/latest";
const RELEASES_PREFIX: &str = "https://github.com/MiicaLabs/kernbook/releases/";
const TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    published_at: Option<String>,
}

fn unavailable(current_version: &str) -> UpdateCheckResult {
    UpdateCheckResult {
        status: UpdateStatus::Unavailable,
        current_version: current_version.to_owned(),
        latest_version: None,
        release_url: None,
        published_at: None,
    }
}

fn fetch(current_version: &str, url: &str) -> Result<Release, String> {
    // Plain HTTP is only accepted for the loopback mock server of the tests.
    let loopback = url.starts_with("http://127.0.0.1:");
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(!loopback)
        .timeout_global(Some(TIMEOUT))
        .build()
        .into();
    let mut response = agent
        .get(url)
        .header("User-Agent", format!("kernbook/{current_version}"))
        .header("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| e.to_string())?;
    let body = response
        .body_mut()
        .read_to_string()
        .map_err(|e| e.to_string())?;
    serde_json::from_str(&body).map_err(|e| e.to_string())
}

/// Asks `url` (the GitHub "latest release" endpoint) for the newest published release. Blocking: call it
/// from a blocking thread. Every failure, and every release that is a draft, a prerelease or not hosted
/// under the project's releases page, yields `Unavailable`; the reason is only logged at debug level.
pub fn check_for_updates(current_version: &str, url: &str) -> UpdateCheckResult {
    let outcome = fetch(current_version, url).and_then(|release| {
        if release.draft || release.prerelease {
            return Err("latest release is a draft or prerelease".to_owned());
        }
        if !release.html_url.starts_with(RELEASES_PREFIX) {
            return Err("release page is not under the project's releases".to_owned());
        }
        let current = semver::Version::parse(current_version).ok_or("invalid current version")?;
        let latest = semver::Version::parse(&release.tag_name).ok_or("invalid release version")?;
        Ok((current, latest, release))
    });
    match outcome {
        Ok((current, latest, release)) => UpdateCheckResult {
            status: if latest > current {
                UpdateStatus::UpdateAvailable
            } else {
                UpdateStatus::UpToDate
            },
            current_version: current_version.to_owned(),
            latest_version: Some(release.tag_name.trim_start_matches('v').to_owned()),
            release_url: Some(release.html_url),
            published_at: release.published_at,
        },
        Err(reason) => {
            tracing::debug!("update check unavailable: {reason}");
            unavailable(current_version)
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    /// Answers one request on loopback with `status` and `body`; returns the URL and the request text.
    fn serve(status: &str, body: &str) -> (String, std::thread::JoinHandle<String>) {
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
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut buf = [0u8; 1024];
            while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                let n = stream.read(&mut buf).unwrap();
                if n == 0 {
                    break;
                }
                request.extend_from_slice(&buf[..n]);
            }
            stream.write_all(reply.as_bytes()).unwrap();
            String::from_utf8_lossy(&request).into_owned()
        });
        (url, handle)
    }

    fn release(tag: &str, url: &str, draft: bool, prerelease: bool) -> String {
        format!(
            r#"{{"tag_name":"{tag}","html_url":"{url}","draft":{draft},"prerelease":{prerelease},"published_at":"2026-01-02T03:04:05Z"}}"#
        )
    }

    const PAGE: &str = "https://github.com/MiicaLabs/kernbook/releases/tag/v1.0.1";

    fn check(current: &str, status: &str, body: &str) -> UpdateCheckResult {
        let (url, server) = serve(status, body);
        let result = check_for_updates(current, &url);
        server.join().unwrap();
        result
    }

    #[test]
    fn newer_release_is_available_and_request_is_minimal() {
        let (url, server) = serve("200 OK", &release("v1.0.1", PAGE, false, false));
        let result = check_for_updates("1.0.0", &url);
        let request = server.join().unwrap().to_ascii_lowercase();
        assert_eq!(result.status, UpdateStatus::UpdateAvailable);
        assert_eq!(result.latest_version.as_deref(), Some("1.0.1"));
        assert_eq!(result.release_url.as_deref(), Some(PAGE));
        assert_eq!(result.published_at.as_deref(), Some("2026-01-02T03:04:05Z"));
        assert!(request.contains("user-agent: kernbook/1.0.0"));
        assert!(request.contains("accept: application/vnd.github+json"));
        assert!(!request.contains("cookie") && !request.contains("authorization"));
    }

    #[test]
    fn same_older_and_prerelease_current_versions() {
        let body = release("v1.0.1", PAGE, false, false);
        assert_eq!(
            check("1.0.1", "200 OK", &body).status,
            UpdateStatus::UpToDate
        );
        assert_eq!(
            check("2.0.0", "200 OK", &body).status,
            UpdateStatus::UpToDate
        );
        assert_eq!(
            check("1.0.1-beta.1", "200 OK", &body).status,
            UpdateStatus::UpdateAvailable
        );
    }

    #[test]
    fn unusable_answers_are_unavailable() {
        let page = |url: &str| release("v9.0.0", url, false, false);
        let cases = [
            ("200 OK", release("v9.0.0", PAGE, true, false)),
            ("200 OK", release("v9.0.0", PAGE, false, true)),
            (
                "200 OK",
                page("https://example.com/MiicaLabs/kernbook/releases/x"),
            ),
            (
                "200 OK",
                page("https://github.com/MiicaLabs/kernbook-evil/releases/x"),
            ),
            ("200 OK", release("latest", PAGE, false, false)),
            ("200 OK", "not json".to_owned()),
            ("403 Forbidden", "{}".to_owned()),
            ("429 Too Many Requests", "{}".to_owned()),
            ("500 Internal Server Error", "{}".to_owned()),
        ];
        for (status, body) in cases {
            let result = check("1.0.0", status, &body);
            assert_eq!(result.status, UpdateStatus::Unavailable, "{status} {body}");
            assert_eq!(result.current_version, "1.0.0");
            assert!(result.latest_version.is_none() && result.release_url.is_none());
        }
    }

    #[test]
    fn invalid_current_version_is_unavailable() {
        assert_eq!(
            check("dev", "200 OK", &release("v1.0.1", PAGE, false, false)).status,
            UpdateStatus::Unavailable
        );
    }

    #[test]
    fn connection_refused_is_unavailable() {
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let result = check_for_updates("1.0.0", &format!("http://127.0.0.1:{port}/latest"));
        assert_eq!(result.status, UpdateStatus::Unavailable);
    }
}
