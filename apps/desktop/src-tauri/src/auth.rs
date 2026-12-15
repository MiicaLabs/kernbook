//! Local owner check before a secret is revealed: Touch ID, or the macOS session password
//! when there is no sensor or the lid is closed.

#[cfg(any(target_os = "macos", test))]
const CANCELLED: &str = "Authentication cancelled";

/// Maps a `LocalAuthentication` error code to the message shown to the user.
#[cfg(any(target_os = "macos", test))]
fn auth_error(code: isize, description: &str) -> String {
    // UserCancel, SystemCancel, AppCancel.
    if matches!(code, -2 | -4 | -9) {
        CANCELLED.into()
    } else {
        format!("Authentication failed: {description}")
    }
}

/// The result of a `LocalAuthentication` reply. Only an explicit success passes: a failure, a missing
/// error object or anything else is a refusal.
#[cfg(any(target_os = "macos", test))]
fn reply_outcome(ok: bool, error: Option<(isize, String)>) -> Result<(), String> {
    match (ok, error) {
        (true, _) => Ok(()),
        (false, Some((code, description))) => Err(auth_error(code, &description)),
        (false, None) => Err(auth_error(0, "unknown error")),
    }
}

/// Runs `fetch` only once `authenticate` has succeeded; a refusal never reaches the value.
pub fn reveal_after<T>(
    authenticate: impl FnOnce() -> Result<(), String>,
    fetch: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    authenticate()?;
    fetch()
}

/// Blocks until the user authenticates; call it from a blocking thread.
#[cfg(target_os = "macos")]
pub fn authenticate(reason: &str) -> Result<(), String> {
    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_foundation::{NSError, NSString};
    use objc2_local_authentication::{LAContext, LAPolicy};

    let (tx, rx) = std::sync::mpsc::channel();
    let reply = RcBlock::new(move |ok: Bool, error: *mut NSError| {
        // SAFETY: on failure LocalAuthentication passes a valid NSError that lives for the call.
        let error =
            unsafe { error.as_ref() }.map(|e| (e.code(), e.localizedDescription().to_string()));
        let result = reply_outcome(ok.as_bool(), error);
        tx.send(result).unwrap_or_default();
    });
    let context = unsafe { LAContext::new() };
    // Refuse up front when the policy cannot be evaluated (no password set, no sensor and no session).
    // SAFETY: plain query on a context nobody else holds.
    unsafe { context.canEvaluatePolicy_error(LAPolicy::DeviceOwnerAuthentication) }
        .map_err(|e| auth_error(e.code(), &e.localizedDescription().to_string()))?;
    // SAFETY: the reply block only owns a channel sender, which is Send.
    unsafe {
        context.evaluatePolicy_localizedReason_reply(
            LAPolicy::DeviceOwnerAuthentication,
            &NSString::from_str(reason),
            &reply,
        );
    }
    rx.recv().unwrap_or_else(|_| Err(CANCELLED.into()))
}

/// Linux has no owner prompt of its own to call: the Secret Service asks the user to unlock a locked
/// collection when the value is read, so the reveal is still gated by the desktop session's keyring.
#[cfg(target_os = "linux")]
pub fn authenticate(_reason: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub fn authenticate(_reason: &str) -> Result<(), String> {
    Err("Revealing secrets requires macOS authentication".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_defers_the_owner_check_to_the_secret_service() {
        assert_eq!(authenticate("reveal"), Ok(()));
    }

    #[test]
    fn cancellation_codes_read_as_a_cancel_and_others_as_a_failure() {
        for code in [-2, -4, -9] {
            assert_eq!(auth_error(code, "x"), CANCELLED);
        }
        assert_eq!(
            auth_error(-1, "bad finger"),
            "Authentication failed: bad finger"
        );
    }

    #[test]
    fn only_an_explicit_success_passes_the_reply() {
        assert_eq!(reply_outcome(true, None), Ok(()));
        assert!(reply_outcome(false, None).is_err());
        assert_eq!(
            reply_outcome(false, Some((-2, "x".into()))),
            Err(CANCELLED.into())
        );
        assert!(reply_outcome(false, Some((-1, "x".into()))).is_err());
    }

    #[test]
    fn the_value_is_never_read_unless_authentication_succeeded() {
        let read = std::cell::Cell::new(false);
        let fetch = || {
            read.set(true);
            Ok("v".to_string())
        };
        assert_eq!(
            reveal_after(|| Err("Authentication cancelled".into()), fetch),
            Err("Authentication cancelled".into())
        );
        assert!(!read.get());
        assert_eq!(reveal_after(|| Ok(()), fetch), Ok("v".to_string()));
        assert!(read.get());
    }

    #[test]
    fn every_non_success_reply_keeps_the_value_unread() {
        let read = std::cell::Cell::new(0);
        let fetch = || {
            read.set(read.get() + 1);
            Ok("v".to_string())
        };
        for (ok, error) in [
            (false, None),
            (false, Some((-1, "x".into()))),
            (false, Some((-2, "x".into()))),
            (false, Some((0, String::new()))),
        ] {
            assert!(reveal_after(|| reply_outcome(ok, error), fetch).is_err());
        }
        assert_eq!(read.get(), 0);
        // A failing read after a successful check is still an error, never an empty value.
        assert!(reveal_after(|| Ok(()), || Err::<String, _>("locked".into())).is_err());
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    #[test]
    fn without_macos_or_linux_there_is_no_way_to_authenticate() {
        assert!(authenticate("x").is_err());
    }
}
