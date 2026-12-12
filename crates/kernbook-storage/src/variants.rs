//! The forms a secret value can take in a cell's output: itself, Base64, percent-encoding and hex.
//! Every form is built in `Zeroizing` memory and never logged.

use zeroize::Zeroizing;

/// A secret shorter than this is only looked for as-is: its encoded forms would be short enough
/// to match ordinary text.
pub const MIN_ENCODED_LEN: usize = 8;

const STANDARD: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const URL_SAFE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Unpadded Base64 of `bytes`.
fn base64(bytes: &[u8], alphabet: &[u8; 64]) -> Zeroizing<String> {
    let mut out = Zeroizing::new(String::with_capacity(bytes.len() * 4 / 3 + 4));
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, b)| n | (u32::from(*b) << (16 - 8 * i)));
        for i in 0..=chunk.len() {
            out.push(char::from(alphabet[((n >> (18 - 6 * i)) & 63) as usize]));
        }
    }
    out
}

/// The part of the Base64 of `secret` that does not depend on the bytes around it in a longer
/// text, for each of the three alignments it can have there. Dropping the characters shared
/// with neighbouring bytes also makes the match independent of `=` padding.
fn base64_alignments(secret: &[u8], alphabet: &[u8; 64]) -> Vec<Zeroizing<String>> {
    (0..3)
        .map(|offset| {
            let mut input = Zeroizing::new(vec![0u8; offset]);
            input.extend_from_slice(secret);
            let encoded = base64(&input, alphabet);
            let skip = [0, 2, 3][offset];
            let end = encoded.len() - usize::from(input.len() % 3 != 0);
            Zeroizing::new(encoded[skip..end].to_owned())
        })
        .collect()
}

fn digit(n: u8, upper: bool) -> char {
    let table = if upper {
        b"0123456789ABCDEF"
    } else {
        b"0123456789abcdef"
    };
    char::from(table[usize::from(n)])
}

fn hex(bytes: &[u8], upper: bool) -> Zeroizing<String> {
    let mut out = Zeroizing::new(String::with_capacity(bytes.len() * 2));
    for b in bytes {
        out.push(digit(b >> 4, upper));
        out.push(digit(b & 15, upper));
    }
    out
}

/// `%XX` for every byte, or only for those outside the RFC 3986 unreserved set.
fn percent(bytes: &[u8], all: bool, upper: bool) -> Zeroizing<String> {
    let mut out = Zeroizing::new(String::with_capacity(bytes.len() * 3));
    for &b in bytes {
        if !all && (b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~')) {
            out.push(char::from(b));
        } else {
            out.push('%');
            out.push(digit(b >> 4, upper));
            out.push(digit(b & 15, upper));
        }
    }
    out
}

/// `secret` and, when it is at least `MIN_ENCODED_LEN` long, its standard and URL-safe Base64
/// (padded or not, at any alignment), its percent-encoded forms and its hex, in either case.
pub fn variants(secret: &str) -> Vec<Zeroizing<String>> {
    let mut out = vec![Zeroizing::new(secret.to_owned())];
    if secret.len() < MIN_ENCODED_LEN {
        return out;
    }
    let bytes = secret.as_bytes();
    for alphabet in [STANDARD, URL_SAFE] {
        out.extend(base64_alignments(bytes, alphabet));
    }
    for upper in [false, true] {
        out.push(hex(bytes, upper));
        out.push(percent(bytes, true, upper));
        let some = percent(bytes, false, upper);
        if *some != secret {
            out.push(some);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(text: &str, secret: &str) -> bool {
        variants(secret).iter().any(|v| text.contains(v.as_str()))
    }

    #[test]
    fn base64_matches_the_reference_encoding() {
        assert_eq!(
            *base64(b"user:p@ss-w0rd!", STANDARD),
            "dXNlcjpwQHNzLXcwcmQh"
        );
        assert_eq!(*base64(b"ab", STANDARD), "YWI");
        assert_eq!(*base64(b"\xfb\xff", STANDARD), "+/8");
        assert_eq!(*base64(b"\xfb\xff", URL_SAFE), "-_8");
    }

    #[test]
    fn base64_is_found_padded_or_not_at_any_alignment() {
        let secret = "s3cr3t/value+1~";
        // 0, 1 and 2 bytes before the secret give its three Base64 alignments.
        for prefix in ["", "k", "kk"] {
            for alphabet in [STANDARD, URL_SAFE] {
                let text = base64(format!("{prefix}{secret}tail").as_bytes(), alphabet);
                assert!(found(&text, secret), "prefix {prefix:?}");
            }
        }
        // The value ends the text: padded, then unpadded.
        for value in ["secret-val", "secret-valu", "secret-value"] {
            let plain = base64(value.as_bytes(), STANDARD);
            let padded = format!("{}{}", *plain, "=".repeat((3 - value.len() % 3) % 3));
            assert!(found(&padded, value), "{padded}");
            assert!(found(&plain, value), "{plain:?}");
        }
    }

    #[test]
    fn percent_and_hex_forms_are_found_in_either_case() {
        let secret = "s3cr3t/value+1~";
        assert!(found("q=s3cr3t%2Fvalue%2B1~", secret));
        assert!(found("q=s3cr3t%2fvalue%2b1~", secret));
        assert!(found(
            "%73%33%63%72%33%74%2F%76%61%6C%75%65%2B%31%7E",
            secret
        ));
        assert!(found(&hex(secret.as_bytes(), false), secret));
        assert!(found(&hex(secret.as_bytes(), true), secret));
    }

    #[test]
    fn short_secrets_and_unrelated_text_have_no_encoded_match() {
        assert_eq!(variants("abc1234").len(), 1);
        assert!(!found(
            "c2VjcjN0LXZhbHVl and other output",
            "unrelated-secret"
        ));
    }
}
