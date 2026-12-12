//! Local owner check before a secret is revealed: Touch ID, or the macOS session password
//! when there is no sensor or the lid is closed.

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
        let result = match unsafe { error.as_ref() } {
            Some(e) if !ok.as_bool() => {
                Err(auth_error(e.code(), &e.localizedDescription().to_string()))
            }
            _ if !ok.as_bool() => Err(auth_error(0, "unknown error")),
            _ => Ok(()),
        };
        tx.send(result).unwrap_or_default();
    });
    let context = unsafe { LAContext::new() };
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

#[cfg(not(target_os = "macos"))]
pub fn authenticate(_reason: &str) -> Result<(), String> {
    Err("Revealing secrets requires macOS authentication".into())
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
