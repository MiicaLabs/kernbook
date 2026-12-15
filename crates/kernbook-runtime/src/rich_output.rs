//! Validation and size caps for the rich MIME outputs of Jupyter `display_data` / `execute_result`.
//!
//! Anything the webview would render (HTML, SVG, images, JSON tables) passes through here first, so a
//! kernel cannot flood the IPC channel or smuggle a non-image payload under an image MIME type.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use kernbook_core::{ExecutionEvent, MimeBundle, RichEncoding};
use serde_json::Value;

pub const TABLE_MAX_ROWS: usize = 50_000;
pub const TABLE_MAX_BYTES: usize = 5 * 1024 * 1024;
pub const TEXT_MAX_BYTES: usize = 5 * 1024 * 1024;
pub const IMAGE_MAX_BYTES: usize = 15 * 1024 * 1024;

const TEXT_MIMES: [&str; 2] = ["text/html", "image/svg+xml"];
const RASTER_MIMES: [&str; 3] = ["image/png", "image/jpeg", "image/webp"];
const JSON_MIME: &str = "application/json";

/// Emits a `RichOutput` (or a structured `Error`) through `on_event` for every rich MIME type of `data`
/// and returns the rest of the bundle (`text/plain`, `text/markdown`, ...) for the legacy event.
pub fn forward(data: MimeBundle, mut on_event: impl FnMut(ExecutionEvent)) -> MimeBundle {
    let mut rest = MimeBundle::new();
    for (mime, value) in data {
        if is_rich(&mime) {
            on_event(validate(&mime, &value).unwrap_or_else(|reason| rejected(&mime, &reason)));
        } else {
            rest.insert(mime, value);
        }
    }
    rest
}

fn is_rich(mime: &str) -> bool {
    mime == JSON_MIME || TEXT_MIMES.contains(&mime) || RASTER_MIMES.contains(&mime)
}

fn rejected(mime: &str, reason: &str) -> ExecutionEvent {
    ExecutionEvent::Error {
        ename: "Output rejected".into(),
        evalue: format!("{mime}: {reason}"),
        traceback: Vec::new(),
    }
}

/// Checks one MIME entry and builds its `RichOutput`; `Err` is the reason it must not be forwarded.
pub fn validate(mime: &str, value: &Value) -> Result<ExecutionEvent, String> {
    if mime == JSON_MIME {
        json_table(value)
    } else if mime == "text/html" {
        capped_text(mime, &text_of(value)?)
    } else if mime == "image/svg+xml" {
        svg(&text_of(value)?)
    } else if RASTER_MIMES.contains(&mime) {
        raster(mime, &text_of(value)?)
    } else {
        Err("unsupported MIME type".into())
    }
}

/// nbformat stores multi-line text either as one string or as an array of line strings.
fn text_of(value: &Value) -> Result<String, String> {
    match value {
        Value::String(s) => Ok(s.clone()),
        Value::Array(lines) => lines
            .iter()
            .map(|l| l.as_str().ok_or("expected text"))
            .collect::<Result<String, _>>()
            .map_err(str::to_owned),
        _ => Err("expected text".into()),
    }
}

fn rich(
    mime: &str,
    data: String,
    encoding: RichEncoding,
    original: Option<usize>,
) -> ExecutionEvent {
    ExecutionEvent::RichOutput {
        mime: mime.into(),
        data,
        encoding,
        truncated: original.is_some(),
        original_bytes: original.map(|n| n as u64),
    }
}

/// The longest prefix of `text` within `max` bytes that ends on a character boundary.
fn cut(text: &str, max: usize) -> &str {
    let mut end = max.min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

fn capped_text(mime: &str, text: &str) -> Result<ExecutionEvent, String> {
    if text.len() <= TEXT_MAX_BYTES {
        return Ok(rich(mime, text.to_owned(), RichEncoding::Utf8, None));
    }
    let kept = cut(text, TEXT_MAX_BYTES).to_owned();
    Ok(rich(mime, kept, RichEncoding::Utf8, Some(text.len())))
}

/// A cut SVG is not valid XML, so an oversized one is refused rather than truncated.
fn svg(text: &str) -> Result<ExecutionEvent, String> {
    if text.len() > TEXT_MAX_BYTES {
        return Err(format!(
            "SVG is {} bytes, the limit is {TEXT_MAX_BYTES}",
            text.len()
        ));
    }
    if !text.contains("<svg") {
        return Err("not an SVG document".into());
    }
    Ok(rich(
        "image/svg+xml",
        text.to_owned(),
        RichEncoding::Utf8,
        None,
    ))
}

fn has_magic(mime: &str, bytes: &[u8]) -> bool {
    match mime {
        "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "image/jpeg" => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
        "image/webp" => bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        _ => false,
    }
}

fn raster(mime: &str, encoded: &str) -> Result<ExecutionEvent, String> {
    let clean: String = encoded
        .chars()
        .filter(|c| !c.is_ascii_whitespace())
        .collect();
    // Refuse before decoding: base64 inflates by 4/3.
    if clean.len() / 4 * 3 > IMAGE_MAX_BYTES + 3 {
        return Err(format!(
            "image is about {} bytes, the limit is {IMAGE_MAX_BYTES}",
            clean.len() / 4 * 3
        ));
    }
    let bytes = STANDARD
        .decode(&clean)
        .map_err(|_| "image is not valid base64".to_owned())?;
    if bytes.len() > IMAGE_MAX_BYTES {
        return Err(format!(
            "image is {} bytes, the limit is {IMAGE_MAX_BYTES}",
            bytes.len()
        ));
    }
    if !has_magic(mime, &bytes) {
        return Err("content does not match the image type".into());
    }
    Ok(rich(mime, clean, RichEncoding::Base64, None))
}

/// Serialised JSON; an array of rows loses its tail rows past `TABLE_MAX_ROWS` or `TABLE_MAX_BYTES`.
fn json_table(value: &Value) -> Result<ExecutionEvent, String> {
    // Jupyter may deliver the document already serialised.
    let parsed;
    let value = match value {
        Value::String(s) => {
            parsed = serde_json::from_str::<Value>(s).map_err(|_| "invalid JSON".to_owned())?;
            &parsed
        }
        other => other,
    };
    let full = serde_json::to_string(value).map_err(|_| "invalid JSON".to_owned())?;
    let rows = match value {
        Value::Array(rows) => rows,
        _ if full.len() <= TABLE_MAX_BYTES => {
            return Ok(rich(JSON_MIME, full, RichEncoding::Utf8, None));
        }
        _ => {
            return Err(format!(
                "JSON is {} bytes, the limit is {TABLE_MAX_BYTES}",
                full.len()
            ));
        }
    };
    if rows.len() <= TABLE_MAX_ROWS && full.len() <= TABLE_MAX_BYTES {
        return Ok(rich(JSON_MIME, full, RichEncoding::Utf8, None));
    }
    let mut keep = rows.len().min(TABLE_MAX_ROWS);
    loop {
        let out = serde_json::to_string(&rows[..keep]).map_err(|_| "invalid JSON".to_owned())?;
        if out.len() <= TABLE_MAX_BYTES {
            return Ok(rich(JSON_MIME, out, RichEncoding::Utf8, Some(full.len())));
        }
        // Shrink in proportion to the overshoot, and always by at least one row.
        let next = keep * TABLE_MAX_BYTES / out.len();
        keep = next.min(keep.saturating_sub(1));
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use serde_json::json;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n0000";

    fn expect_rich(
        event: Result<ExecutionEvent, String>,
    ) -> (String, RichEncoding, bool, Option<u64>) {
        match event {
            Ok(ExecutionEvent::RichOutput {
                data,
                encoding,
                truncated,
                original_bytes,
                ..
            }) => (data, encoding, truncated, original_bytes),
            other => panic!("expected a rich output, got {other:?}"),
        }
    }

    #[test]
    fn legacy_events_still_deserialize() {
        // Rows cached by the first release have no rich_output variant and no new fields.
        let legacy = r#"[
            {"type":"stream","stream":"stdout","text":"hi\n"},
            {"type":"display_data","data":{"text/plain":"x"}},
            {"type":"execute_result","execution_count":1,"data":{"text/plain":"2"}},
            {"type":"table","columns":["a"],"rows":[["1"]],"total_rows":1,"truncated":false}
        ]"#;
        let events: Vec<ExecutionEvent> = serde_json::from_str(legacy).expect("legacy rows");
        assert_eq!(events.len(), 4);
        let rich = r#"{"type":"rich_output","mime":"text/html","data":"<b>x</b>","encoding":"utf8","truncated":false}"#;
        let event: ExecutionEvent = serde_json::from_str(rich).expect("rich row");
        assert!(matches!(
            event,
            ExecutionEvent::RichOutput {
                original_bytes: None,
                ..
            }
        ));
    }

    #[test]
    fn valid_images_pass_with_whitespace_stripped() {
        let encoded = STANDARD.encode(PNG);
        let spaced = format!("{}\n{}", &encoded[..4], &encoded[4..]);
        let (data, enc, truncated, _) = expect_rich(validate("image/png", &json!(spaced)));
        assert_eq!(
            (data, enc, truncated),
            (encoded, RichEncoding::Base64, false)
        );
        let webp = STANDARD.encode(b"RIFF\0\0\0\0WEBPVP8 ");
        assert!(validate("image/webp", &json!(webp)).is_ok());
        let jpeg = STANDARD.encode([0xFF, 0xD8, 0xFF, 0xE0, 1]);
        assert!(validate("image/jpeg", &json!(jpeg)).is_ok());
    }

    #[test]
    fn spoofed_images_are_rejected() {
        let png = json!(STANDARD.encode(PNG));
        assert!(validate("image/jpeg", &png).is_err());
        assert!(validate("image/webp", &png).is_err());
        let html = json!(STANDARD.encode("<script>alert(1)</script>"));
        assert!(validate("image/png", &html).is_err());
        assert!(validate("image/png", &json!("not base64 !!")).is_err());
        assert!(validate("image/png", &json!(7)).is_err());
        // RIFF without the WEBP tag.
        let wav = json!(STANDARD.encode(b"RIFF\0\0\0\0WAVEfmt "));
        assert!(validate("image/webp", &wav).is_err());
    }

    #[test]
    fn oversized_image_is_an_error_not_a_truncation() {
        let mut big = PNG.to_vec();
        big.resize(IMAGE_MAX_BYTES + 1, 0);
        assert!(validate("image/png", &json!(STANDARD.encode(&big))).is_err());
        big.truncate(IMAGE_MAX_BYTES);
        assert!(validate("image/png", &json!(STANDARD.encode(&big))).is_ok());
    }

    #[test]
    fn html_is_truncated_at_five_megabytes() {
        let html = "é".repeat(TEXT_MAX_BYTES); // 2 bytes each
        let (data, enc, truncated, original) = expect_rich(validate("text/html", &json!(html)));
        assert!(data.len() <= TEXT_MAX_BYTES && data.len() > TEXT_MAX_BYTES - 2);
        assert_eq!(enc, RichEncoding::Utf8);
        assert!(truncated);
        assert_eq!(original, Some(2 * TEXT_MAX_BYTES as u64));
        let (_, _, truncated, original) =
            expect_rich(validate("text/html", &json!(["<p>", "x</p>"])));
        assert_eq!((truncated, original), (false, None));
    }

    #[test]
    fn svg_is_checked_and_never_truncated() {
        assert!(validate("image/svg+xml", &json!("<svg xmlns='x'/>")).is_ok());
        assert!(validate("image/svg+xml", &json!("<html></html>")).is_err());
        let big = format!("<svg>{}</svg>", "a".repeat(TEXT_MAX_BYTES));
        assert!(validate("image/svg+xml", &json!(big)).is_err());
    }

    #[test]
    fn json_rows_are_capped_at_fifty_thousand() {
        let rows: Vec<Value> = (0..TABLE_MAX_ROWS + 10).map(|i| json!([i])).collect();
        let (data, _, truncated, original) = expect_rich(validate(JSON_MIME, &Value::Array(rows)));
        let kept: Vec<Value> = serde_json::from_str(&data).expect("json");
        assert_eq!(kept.len(), TABLE_MAX_ROWS);
        assert!(truncated && original.is_some());
    }

    #[test]
    fn json_rows_are_capped_at_five_megabytes() {
        let cell = "x".repeat(1000);
        let rows: Vec<Value> = (0..6000).map(|_| json!([cell])).collect();
        let (data, _, truncated, _) = expect_rich(validate(JSON_MIME, &Value::Array(rows)));
        assert!(data.len() <= TABLE_MAX_BYTES && truncated);
        let huge = json!({ "blob": "x".repeat(TABLE_MAX_BYTES) });
        assert!(validate(JSON_MIME, &huge).is_err());
        assert!(validate(JSON_MIME, &json!("{broken")).is_err());
    }

    #[test]
    fn forward_splits_rich_from_plain() {
        let mut bundle = MimeBundle::new();
        bundle.insert("text/plain".into(), json!("<df>"));
        bundle.insert("text/html".into(), json!("<table/>"));
        bundle.insert("image/png".into(), json!("AAAA"));
        let mut events = Vec::new();
        let rest = forward(bundle, |e| events.push(e));
        assert_eq!(rest.keys().collect::<Vec<_>>(), ["text/plain"]);
        // The bundle is ordered by MIME type: the bogus PNG first, then the HTML.
        assert!(matches!(events[0], ExecutionEvent::Error { .. }));
        assert!(matches!(events[1], ExecutionEvent::RichOutput { .. }));
    }
}
