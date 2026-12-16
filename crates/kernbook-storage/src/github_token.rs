//! The GitHub OAuth token of the Device Flow, kept in the OS secure store (macOS Keychain, Linux Secret
//! Service). One entry holds `login\ntoken`. Nothing is ever written anywhere else instead.

use crate::secrets::SecretError;
use keyring::Entry;
use zeroize::Zeroizing;

const SERVICE: &str = "kernbook-github-oauth";
const ACCOUNT: &str = "github.com";

/// The signed-in GitHub login and its token (wiped from memory on drop).
pub struct GithubToken {
    pub login: String,
    pub token: Zeroizing<String>,
}

fn describe(err: keyring::Error) -> String {
    match err {
        keyring::Error::PlatformFailure(e) | keyring::Error::NoStorageAccess(e)
            if cfg!(target_os = "linux") =>
        {
            SecretError::StoreUnavailable(e.to_string()).to_string()
        }
        other => SecretError::Other(other.to_string()).to_string(),
    }
}

fn entry() -> Result<Entry, String> {
    Entry::new(SERVICE, ACCOUNT).map_err(describe)
}

fn encode(login: &str, token: &str) -> Result<Zeroizing<String>, String> {
    if login.is_empty() || login.contains('\n') || token.is_empty() || token.contains('\n') {
        return Err("invalid GitHub login or token".into());
    }
    Ok(Zeroizing::new(format!("{login}\n{token}")))
}

fn decode(value: Zeroizing<String>) -> Option<GithubToken> {
    let (login, token) = value.split_once('\n')?;
    (!login.is_empty() && !token.is_empty()).then(|| GithubToken {
        login: login.to_owned(),
        token: Zeroizing::new(token.to_owned()),
    })
}

pub fn save(login: &str, token: &str) -> Result<(), String> {
    entry()?
        .set_password(&encode(login, token)?)
        .map_err(describe)
}

/// `None` when nothing is stored (or the entry is malformed).
pub fn load() -> Result<Option<GithubToken>, String> {
    match entry()?.get_password() {
        Ok(value) => Ok(decode(Zeroizing::new(value))),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(describe(e)),
    }
}

/// Deleting what is not there succeeds.
pub fn delete() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(describe(e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn value_round_trips_and_rejects_bad_input() {
        let value = encode("octo", "gho_abc").unwrap_or_default();
        let back = decode(value);
        assert_eq!(back.as_ref().map(|t| t.login.as_str()), Some("octo"));
        assert_eq!(back.as_ref().map(|t| t.token.as_str()), Some("gho_abc"));
        assert!(encode("octo", "a\nb").is_err());
        assert!(encode("", "t").is_err());
        assert!(decode(Zeroizing::new("no-separator".into())).is_none());
    }
}
