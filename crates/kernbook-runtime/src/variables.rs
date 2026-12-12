//! Lists the variables of a Jupyter kernel without disturbing the user's session.

use kernbook_core::{MimeBundle, VariableInfo, VariableSource};
use serde::Deserialize;

use crate::{Error, Result};

/// IPython code that prints the user's variables as one JSON array.
/// Everything lives in a function that is deleted afterwards, so no helper name leaks into the user's namespace.
pub const PYTHON_PROBE: &str = r#"def __kb_vars():
    import inspect, json, types
    shell = get_ipython()
    out = []
    for name, value in list(shell.user_ns.items()):
        if name.startswith('_') or name in shell.user_ns_hidden or isinstance(value, types.ModuleType):
            continue
        # Functions and classes that were imported, not defined in the notebook.
        if (inspect.isroutine(value) or inspect.isclass(value)) and getattr(value, '__module__', None) != '__main__':
            continue
        try:
            preview = repr(value)[:120]
        except Exception:
            preview = '<unprintable>'
        out.append({'name': name, 'var_type': type(value).__name__, 'value_preview': preview})
    return json.dumps(out)
print(__kb_vars())
del __kb_vars
"#;

#[derive(Deserialize)]
struct PythonVariable {
    name: String,
    var_type: String,
    value_preview: String,
}

/// Reads the output of `PYTHON_PROBE`; the JSON is its last line.
pub fn parse_python(stdout: &str) -> Result<Vec<VariableInfo>> {
    let json = stdout
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("[]");
    let variables: Vec<PythonVariable> = serde_json::from_str(json.trim())
        .map_err(|e| Error::Kernel(format!("unreadable variable list from the kernel: {e}")))?;
    Ok(variables
        .into_iter()
        .map(|v| VariableInfo {
            name: v.name,
            var_type: v.var_type,
            value_preview: v.value_preview,
            source: VariableSource::Python,
        })
        .collect())
}

/// Reads the outputs of EvCxR's `:vars`: `name: Type` lines in `text/plain`, or a two-column table in `text/html`.
/// A value is never shown, because showing it would mean evaluating the variable.
pub fn parse_evcxr(outputs: &[MimeBundle]) -> Vec<VariableInfo> {
    outputs
        .iter()
        .flat_map(|data| {
            let pairs: Vec<(String, String)> = match (data.get("text/plain"), data.get("text/html"))
            {
                (Some(text), _) if text.is_string() => text
                    .as_str()
                    .unwrap_or_default()
                    .lines()
                    .filter_map(|l| l.split_once(": "))
                    .map(|(n, t)| (n.to_string(), t.to_string()))
                    .collect(),
                (_, Some(html)) => html_cells(html.as_str().unwrap_or_default())
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|[name, var_type]| (name.clone(), var_type.clone()))
                    .collect(),
                _ => Vec::new(),
            };
            pairs
        })
        .filter(|(name, _)| !name.trim().is_empty())
        .map(|(name, var_type)| VariableInfo {
            name: name.trim().to_string(),
            var_type: var_type.trim().to_string(),
            value_preview: String::new(),
            source: VariableSource::Rust,
        })
        .collect()
}

/// The text of each `<td>` of `html`, with the entities EvCxR escapes decoded.
fn html_cells(html: &str) -> Vec<String> {
    html.split("<td>")
        .skip(1)
        .filter_map(|part| part.split("</td>").next())
        .map(|text| {
            text.replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&amp;", "&")
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use serde_json::json;

    fn bundle(mime: &str, text: &str) -> MimeBundle {
        MimeBundle::from([(mime.to_string(), json!(text))])
    }

    #[test]
    fn parses_the_json_line_printed_by_the_python_probe() {
        let vars = parse_python(
            "warning noise\n[{\"name\": \"df\", \"var_type\": \"DataFrame\", \"value_preview\": \"a  b\\n0  1  2\"}, \
             {\"name\": \"n\", \"var_type\": \"int\", \"value_preview\": \"3\"}]\n",
        )
        .unwrap();
        assert_eq!(vars.len(), 2);
        assert_eq!(vars[0].name, "df");
        assert_eq!(vars[0].value_preview, "a  b\n0  1  2");
        assert_eq!(
            (vars[1].var_type.as_str(), vars[1].source),
            ("int", VariableSource::Python)
        );
        assert!(parse_python("\n").unwrap().is_empty());
        assert!(parse_python("Traceback: boom").is_err());
    }

    #[test]
    fn parses_evcxr_vars_from_plain_text() {
        let vars = parse_evcxr(&[bundle(
            "text/plain",
            "x: i32\nnames: std::vec::Vec<alloc::string::String>\nmap: HashMap<String, u8>\n",
        )]);
        let got: Vec<_> = vars
            .iter()
            .map(|v| (v.name.as_str(), v.var_type.as_str()))
            .collect();
        assert_eq!(
            got,
            [
                ("x", "i32"),
                ("names", "std::vec::Vec<alloc::string::String>"),
                ("map", "HashMap<String, u8>"),
            ]
        );
        assert!(
            vars.iter()
                .all(|v| v.value_preview.is_empty() && v.source == VariableSource::Rust)
        );
    }

    #[test]
    fn parses_evcxr_vars_from_html_when_there_is_no_plain_text() {
        // EvCxR closes its rows with a second `<tr>`, and escapes `<`, `>` and `&`.
        let html = "<table><tr><th>Variable</th><th>Type</th></tr>\
                    <tr><td>v</td><td>Vec&lt;&amp;str&gt;</td><tr>\
                    <tr><td>n</td><td>u8</td><tr></table>";
        let vars = parse_evcxr(&[bundle("text/html", html)]);
        assert_eq!(vars.len(), 2);
        assert_eq!(
            (vars[0].name.as_str(), vars[0].var_type.as_str()),
            ("v", "Vec<&str>")
        );
        assert_eq!(vars[1].name, "n");
    }

    #[test]
    fn evcxr_with_no_variables_or_other_output_lists_nothing() {
        assert!(parse_evcxr(&[bundle("text/plain", "")]).is_empty());
        assert!(parse_evcxr(&[bundle("image/png", "x")]).is_empty());
        assert!(parse_evcxr(&[]).is_empty());
    }
}
