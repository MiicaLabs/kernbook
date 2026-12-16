//! Credential rules of Git sync: which remotes may receive a token, how secrets are scrubbed from
//! text, and the storage seam for the GitHub OAuth token.

use zeroize::Zeroizing;

/// The GitHub OAuth token and the login it belongs to, as kept in the OS secure store.
pub struct StoredToken {
    pub login: String,
    pub token: Zeroizing<String>,
}

/// Where the OAuth token lives. The runtime cannot depend on the storage crate, so the app implements this
/// over the OS keychain. There is no plain-text fallback behind it.
pub trait TokenStore: Send + Sync {
    fn load(&self) -> Result<Option<StoredToken>, String>;
    fn save(&self, login: &str, token: &str) -> Result<(), String>;
    fn delete(&self) -> Result<(), String>;
}

/// A token is only ever handed to `https://github.com/...`: exact scheme, exact host, no userinfo, no port.
pub fn github_token_allowed(remote_url: &str) -> bool {
    github_https_path(remote_url).is_some()
}

/// The part after `https://github.com` when the URL is exactly that host over https.
fn github_https_path(url: &str) -> Option<&str> {
    let url = url.trim();
    if url
        .chars()
        .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return None;
    }
    let rest = url
        .get(..8)
        .filter(|s| s.eq_ignore_ascii_case("https://"))
        .map(|_| &url[8..])?;
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    (&rest[..authority_end] == "github.com").then(|| &rest[authority_end..])
}

/// `owner/name` for `https://github.com/owner/name(.git)` and the SSH forms `git@github.com:owner/name.git`
/// and `ssh://git@github.com/owner/name.git`. Display only: a token is never injected for SSH.
pub fn github_repo(remote_url: &str) -> Option<String> {
    let url = remote_url.trim();
    let path = github_https_path(url)
        .or_else(|| url.strip_prefix("git@github.com:"))
        .or_else(|| url.strip_prefix("ssh://git@github.com/"))?;
    let path = path.split(['?', '#']).next().unwrap_or_default();
    let path = path.trim_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);
    let mut parts = path.split('/');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(owner), Some(name), None) if !owner.is_empty() && !name.is_empty() => {
            Some(format!("{owner}/{name}"))
        }
        _ => None,
    }
}

/// `url` with the `user:password@` part of its authority replaced by `replacement` (removed when empty).
fn map_userinfo(text: &str, replacement: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(i) = rest.find("://") {
        let (head, tail) = rest.split_at(i + 3);
        out.push_str(head);
        let end = tail
            .find(|c: char| c == '/' || c == '?' || c == '#' || c.is_whitespace())
            .unwrap_or(tail.len());
        match tail[..end].rfind('@') {
            Some(at) => {
                out.push_str(replacement);
                out.push_str(&tail[at + 1..end]);
            }
            None => out.push_str(&tail[..end]),
        }
        rest = &tail[end..];
    }
    out.push_str(rest);
    out
}

/// A remote URL for display, without credentials.
pub fn strip_credentials(url: &str) -> String {
    map_userinfo(url, "")
}

const TOKEN_PREFIXES: [&str; 6] = ["gho_", "ghp_", "github_pat_", "ghu_", "ghs_", "ghr_"];

fn redact_token_patterns(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(i) = TOKEN_PREFIXES.iter().filter_map(|p| rest.find(p)).min() {
        out.push_str(&rest[..i]);
        let tail = &rest[i..];
        let end = tail
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(tail.len());
        out.push_str("[REDACTED]");
        rest = &tail[end..];
    }
    out.push_str(rest);
    out
}

/// `text` without the exact `secrets` given, GitHub token shapes, or URL credentials. Applied to everything
/// that leaves the backend: command output, messages, errors, logs.
pub fn redact(text: &str, secrets: &[&str]) -> String {
    let mut out = text.to_owned();
    for secret in secrets.iter().filter(|s| s.len() >= 4) {
        out = out.replace(secret, "[REDACTED]");
    }
    redact_token_patterns(&map_userinfo(&out, "***@"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_goes_only_to_https_github_com() {
        for ok in [
            "https://github.com/o/r.git",
            "https://github.com/o/r",
            "https://github.com",
            "HTTPS://github.com/o/r",
        ] {
            assert!(github_token_allowed(ok), "{ok}");
        }
        for bad in [
            "http://github.com/o/r",
            "https://github.com.evil.org/o/r",
            "https://evil.com/github.com/x",
            "https://evil.com\\@github.com/o/r",
            "https://user@github.com/o/r",
            "https://user:pw@github.com/o/r",
            "https://github.com@evil.com/o/r",
            "https://github.com:8443/o/r",
            "https://github.com:443/o/r",
            "https://evilgithub.com/o/r",
            "https://api.github.com/o/r",
            "https://github.com /o/r",
            "git@github.com:o/r.git",
            "ssh://git@github.com/o/r.git",
            "git://github.com/o/r.git",
            "/tmp/remote.git",
            "",
        ] {
            assert!(!github_token_allowed(bad), "{bad}");
        }
    }

    #[test]
    fn repo_name_from_https_and_ssh() {
        for url in [
            "https://github.com/acme/kern.git",
            "https://github.com/acme/kern/",
            "git@github.com:acme/kern.git",
            "ssh://git@github.com/acme/kern.git",
        ] {
            assert_eq!(github_repo(url).as_deref(), Some("acme/kern"), "{url}");
        }
        for url in [
            "https://evil.com/acme/kern.git",
            "https://github.com/acme",
            "https://github.com/a/b/c",
            "git@gitlab.com:acme/kern.git",
        ] {
            assert_eq!(github_repo(url), None, "{url}");
        }
    }

    #[test]
    fn redacts_token_shapes_userinfo_and_exact_values() {
        let text = "push https://me:s3cret@github.com/o/r failed with gho_AbC123xyz and \
                    github_pat_11AA_bb, ghp_x ghu_y ghs_z, device d3v1c3c0d3";
        let out = redact(text, &["d3v1c3c0d3"]);
        for leaked in [
            "s3cret",
            "gho_",
            "AbC123",
            "github_pat_",
            "ghp_",
            "ghu_",
            "ghs_",
            "d3v1c3c0d3",
        ] {
            assert!(!out.contains(leaked), "{leaked} in {out}");
        }
        assert!(out.contains("https://***@github.com/o/r"));
        // A plain URL, an SSH remote and short secrets are left alone.
        assert_eq!(
            redact("https://github.com/o/r git@github.com:o/r.git", &["ab"]),
            "https://github.com/o/r git@github.com:o/r.git"
        );
    }

    #[test]
    fn display_url_has_no_credentials() {
        assert_eq!(
            strip_credentials("https://x-access-token:abc@github.com/o/r.git"),
            "https://github.com/o/r.git"
        );
        assert_eq!(
            strip_credentials("git@github.com:o/r.git"),
            "git@github.com:o/r.git"
        );
    }
}
