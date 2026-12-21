use crate::{Cell, CrateDependency, Dependency, DependencyLanguage, NotebookDocument, PinMode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Default, Serialize, Deserialize)]
struct Frontmatter {
    #[serde(default)]
    kernelspec: Option<KernelspecMeta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    kernbook: Option<KernbookMeta>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct KernelspecMeta {
    name: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct KernbookMeta {
    /// Legacy Rust-only list, still read from older notebooks and mirrored for older readers.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    crates: Vec<CrateDependency>,
    /// Unified polyglot dependencies.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    dependencies: Vec<Dependency>,
}

/// Parses a plain Markdown file with optional YAML frontmatter into a `NotebookDocument`.
pub fn parse_markdown_notebook(path: impl Into<String>, input: &str) -> NotebookDocument {
    let mut default_kernel = "rust".to_string();
    let mut crates = Vec::new();
    let mut dependencies = Vec::new();
    let mut body = input;

    if let Some(rest) = input.strip_prefix("---\n")
        && let Some((yaml, after)) = rest.split_once("\n---\n")
    {
        if let Ok(fm) = serde_yaml::from_str::<Frontmatter>(yaml) {
            if let Some(ks) = fm.kernelspec
                && !ks.name.is_empty()
            {
                default_kernel = ks.name;
            }
            if let Some(kb) = fm.kernbook {
                if kb.dependencies.is_empty() {
                    // Legacy notebooks only carry Rust crates.
                    dependencies = kb
                        .crates
                        .iter()
                        .map(Dependency::from_crate)
                        .collect::<Vec<_>>();
                } else {
                    dependencies = kb.dependencies;
                }
                crates = dependencies
                    .iter()
                    .filter(|d| d.language == DependencyLanguage::Rust)
                    .filter_map(|d| d.to_crate().ok())
                    .collect();
            }
        }
        body = after;
    }

    let mut cells = Vec::new();
    let mut md_buf = String::new();
    let mut in_code = false;
    let mut code_lang = String::new();
    let mut code_pin = None;
    let mut code_readonly = false;
    let mut code_buf = String::new();
    // The fence lines as written: a fence still open at the end of the file goes back to the note.
    let mut raw_fence = String::new();

    for line in body.lines() {
        if in_code {
            raw_fence.push_str(line);
            raw_fence.push('\n');
        }
        if !in_code {
            if let Some(fence_info) = line.strip_prefix("```") {
                raw_fence.clear();
                raw_fence.push_str(line);
                raw_fence.push('\n');
                in_code = true;
                let mut words = fence_info.split_whitespace();
                code_lang = match words.next().unwrap_or(&default_kernel) {
                    "golang" => "go",
                    tag => tag,
                }
                .to_string();
                let attrs: Vec<&str> = words.collect();
                code_readonly = attrs.contains(&"readonly");
                code_pin = parse_pin(attrs.into_iter().filter(|w| *w != "readonly"));
                code_buf.clear();
            } else {
                md_buf.push_str(line);
                md_buf.push('\n');
            }
        } else if line.trim() == "```" {
            if !md_buf.trim().is_empty() {
                cells.push(Cell::Markdown {
                    id: Uuid::new_v4().to_string(),
                    source: md_buf.trim().to_string(),
                });
            }
            md_buf.clear();
            cells.push(Cell::Code {
                id: Uuid::new_v4().to_string(),
                language: if code_lang.is_empty() {
                    default_kernel.clone()
                } else {
                    code_lang.clone()
                },
                source: code_buf.trim_end_matches('\n').to_string(),
                execution_count: None,
                pin: code_pin,
                readonly: code_readonly,
            });
            in_code = false;
            code_buf.clear();
        } else {
            code_buf.push_str(line);
            code_buf.push('\n');
        }
    }

    if in_code {
        md_buf.push_str(&raw_fence);
    }
    if !md_buf.trim().is_empty() {
        cells.push(Cell::Markdown {
            id: Uuid::new_v4().to_string(),
            source: md_buf.trim().to_string(),
        });
    }

    NotebookDocument {
        path: path.into(),
        default_kernel,
        crates,
        dependencies,
        cells,
    }
}

/// Reads the fence attributes after the language: `pinned` (Shortcut) or `pinned background` (Background).
fn parse_pin<'a>(mut words: impl Iterator<Item = &'a str>) -> Option<PinMode> {
    if words.next() != Some("pinned") {
        return None;
    }
    Some(if words.next() == Some("background") {
        PinMode::Background
    } else {
        PinMode::Shortcut
    })
}

/// Serializes a `NotebookDocument` back to clean, Git-friendly Markdown (no outputs embedded).
pub fn serialize_markdown_notebook(doc: &NotebookDocument) -> String {
    let mut out = String::new();
    // Documents built with the legacy field only still serialize their Rust crates.
    let dependencies: Vec<Dependency> = if doc.dependencies.is_empty() {
        doc.crates.iter().map(Dependency::from_crate).collect()
    } else {
        doc.dependencies.clone()
    };
    let legacy_crates: Vec<CrateDependency> = dependencies
        .iter()
        .filter(|d| d.language == DependencyLanguage::Rust)
        .filter_map(|d| d.to_crate().ok())
        .collect();
    let fm = Frontmatter {
        kernelspec: Some(KernelspecMeta {
            name: doc.default_kernel.clone(),
        }),
        kernbook: if dependencies.is_empty() {
            None
        } else {
            Some(KernbookMeta {
                crates: legacy_crates,
                dependencies,
            })
        },
    };

    if let Ok(yaml) = serde_yaml::to_string(&fm) {
        out.push_str("---\n");
        out.push_str(&yaml);
        out.push_str("---\n\n");
    }

    for (idx, cell) in doc.cells.iter().enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        match cell {
            Cell::Markdown { source, .. } => {
                out.push_str(source.trim());
                out.push('\n');
            }
            Cell::Code {
                language,
                source,
                pin,
                readonly,
                ..
            } => {
                out.push_str("```");
                out.push_str(language);
                match pin {
                    Some(PinMode::Shortcut) => out.push_str(" pinned"),
                    Some(PinMode::Background) => out.push_str(" pinned background"),
                    None => {}
                }
                if *readonly {
                    out.push_str(" readonly");
                }
                out.push('\n');
                out.push_str(source);
                out.push_str("\n```\n");
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_readonly_attribute_round_trips_next_to_a_pin() {
        let src = "---\nkernelspec:\n  name: rust\n---\n\n```python pinned background readonly\nprint(1)\n```\n\n```sql readonly\nselect 1\n```\n";
        let doc = parse_markdown_notebook("a.md", src);
        let flags: Vec<_> = doc
            .cells
            .iter()
            .map(|c| match c {
                Cell::Code { pin, readonly, .. } => (*pin, *readonly),
                Cell::Markdown { .. } => (None, false),
            })
            .collect();
        assert_eq!(flags, [(Some(PinMode::Background), true), (None, true)]);
        assert_eq!(serialize_markdown_notebook(&doc), src);
    }

    #[test]
    fn an_unclosed_fence_stays_note_text_and_round_trips() {
        let src = "---\nkernelspec:\n  name: rust\n---\n\n# Intro\n\n```rust\nlet x = 1;\n```\n\nNotes\n```\nunfinished\n\nmore text\n";
        let doc = parse_markdown_notebook("a.md", src);
        assert!(
            matches!(doc.cells.last(), Some(Cell::Markdown { source, .. }) if source.ends_with("more text")),
            "{:?}",
            doc.cells
        );
        assert_eq!(serialize_markdown_notebook(&doc), src);
    }

    #[test]
    fn round_trips_cells_and_kernel() {
        let src = "---\nkernelspec:\n  name: python\n---\n\n# Title\n\n```python\nprint(1)\n```\n";
        let doc = parse_markdown_notebook("a.md", src);
        assert_eq!(doc.default_kernel, "python");
        assert_eq!(doc.cells.len(), 2);
        let again = parse_markdown_notebook("a.md", &serialize_markdown_notebook(&doc));
        assert_eq!(again.cells.len(), 2);
        assert_eq!(again.default_kernel, "python");
    }

    #[test]
    fn typescript_javascript_and_go_fences_round_trip_with_their_tags() {
        let src = "```ts\n1\n```\n\n```typescript pinned\n2\n```\n\n```js pinned background\n3\n```\n\n```javascript\n4\n```\n\n```go pinned background\n5\n```\n\n```golang\n6\n```\n";
        let out = serialize_markdown_notebook(&parse_markdown_notebook("a.md", src));
        for want in [
            "```ts\n1",
            "```typescript pinned\n2",
            "```js pinned background\n3",
            "```javascript\n4",
            "```go pinned background\n5",
            "```go\n6",
        ] {
            assert!(out.contains(want), "{want}: {out}");
        }
    }

    #[test]
    fn round_trips_markdown_rust_and_sql_cells_in_order() {
        let src = "# Intro\n\n```rust\nlet x = 1;\n```\n\nSome notes\n\n```sql\nSELECT 1;\n```\n";
        let doc = parse_markdown_notebook("a.md", src);
        let again = parse_markdown_notebook("a.md", &serialize_markdown_notebook(&doc));
        let shape = |d: &NotebookDocument| {
            d.cells
                .iter()
                .map(|c| match c {
                    Cell::Markdown { source, .. } => ("markdown".to_string(), source.clone()),
                    Cell::Code {
                        language, source, ..
                    } => (language.clone(), source.clone()),
                })
                .collect::<Vec<_>>()
        };
        let kinds: Vec<_> = shape(&again).into_iter().map(|(k, _)| k).collect();
        assert_eq!(kinds, ["markdown", "rust", "markdown", "sql"]);
        assert_eq!(shape(&doc), shape(&again));
    }

    #[test]
    fn omits_kernbook_key_without_crates() {
        let doc = parse_markdown_notebook("a.md", "# Title\n\n```python\nprint(1)\n```\n");
        let out = serialize_markdown_notebook(&doc);
        assert!(!out.contains("kernbook:"), "{out}");
        assert_eq!(parse_markdown_notebook("a.md", &out).cells.len(), 2);
    }

    fn pins(doc: &NotebookDocument) -> Vec<Option<PinMode>> {
        doc.cells
            .iter()
            .filter_map(|c| match c {
                Cell::Code { pin, .. } => Some(*pin),
                Cell::Markdown { .. } => None,
            })
            .collect()
    }

    #[test]
    fn pin_attributes_round_trip_and_legacy_fences_stay_unpinned() {
        let src = "```rust\n1\n```\n\n```rust pinned\n2\n```\n\n```python pinned background\n3\n```\n\n```sql\n4\n```\n";
        let doc = parse_markdown_notebook("a.md", src);
        assert_eq!(
            pins(&doc),
            [
                None,
                Some(PinMode::Shortcut),
                Some(PinMode::Background),
                None
            ]
        );
        let out = serialize_markdown_notebook(&doc);
        assert!(out.contains("```rust pinned\n2"), "{out}");
        assert!(out.contains("```python pinned background\n3"), "{out}");
        assert!(out.contains("```rust\n1"), "{out}");
        assert_eq!(pins(&parse_markdown_notebook("a.md", &out)), pins(&doc));
    }

    #[test]
    fn serialization_is_stable_and_reordering_is_lossless() {
        let src = "---\nkernelspec:\n  name: rust\n---\n\n# Intro\n\n```rust pinned\nlet x = 1;\n```\n\nNotes\n\n```python pinned background\nprint(1)\n```\n";
        let doc = parse_markdown_notebook("a.md", src);
        let once = serialize_markdown_notebook(&doc);
        assert_eq!(
            once, src,
            "an already-normalised notebook is byte-identical"
        );

        let mut moved = doc;
        let cell = moved.cells.remove(3);
        moved.cells.insert(0, cell);
        let out = serialize_markdown_notebook(&moved);
        let expected = "---\nkernelspec:\n  name: rust\n---\n\n```python pinned background\nprint(1)\n```\n\n# Intro\n\n```rust pinned\nlet x = 1;\n```\n\nNotes\n";
        assert_eq!(out, expected);
        assert_eq!(
            serialize_markdown_notebook(&parse_markdown_notebook("a.md", &out)),
            out
        );
    }

    #[test]
    fn gfm_blocks_are_preserved_verbatim() {
        let note = "# Title\n\n- [ ] todo\n- [x] done\n\n> quote\n\n> [!NOTE]\n> callout\n\n---\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n**bold** _it_ `code` ~~gone~~ [l](https://x.y)";
        let src =
            format!("---\nkernelspec:\n  name: rust\n---\n\n{note}\n\n```rust\nlet x = 1;\n```\n");
        let doc = parse_markdown_notebook("a.md", &src);
        let Some(Cell::Markdown { source, .. }) = doc.cells.first() else {
            panic!("first cell is markdown");
        };
        assert_eq!(source, note);
        assert_eq!(serialize_markdown_notebook(&doc), src);
    }

    #[test]
    fn round_trips_unified_dependencies_for_every_language() {
        let src = "---\nkernelspec:\n  name: python\nkernbook:\n  crates:\n  - name: serde\n    version: '1'\n    features:\n    - derive\n  dependencies:\n  - language: rust\n    name: serde\n    version: '1'\n    features:\n    - derive\n    defaultFeatures: false\n  - language: python\n    name: requests\n    version: '>=2,<3'\n    extras:\n    - socks\n  - language: js\n    name: zod\n    version: ^3\n    registry: https://registry.npmjs.org\n  - language: go\n    name: ''\n    version: v1.6.0\n    module: github.com/google/uuid\n---\n\n# Title\n\n```python\nprint(1)\n```\n";
        let doc = parse_markdown_notebook("a.md", src);
        assert_eq!(doc.dependencies.len(), 4);
        assert_eq!(doc.dependencies[0].language, DependencyLanguage::Rust);
        assert!(!doc.dependencies[0].default_features);
        assert_eq!(doc.dependencies[1].extras, ["socks"]);
        assert_eq!(
            doc.dependencies[2].registry.as_deref(),
            Some("https://registry.npmjs.org")
        );
        assert_eq!(
            doc.dependencies[3].effective_name(),
            "github.com/google/uuid"
        );
        // The legacy mirror only carries the Rust entry.
        assert_eq!(doc.crates.len(), 1);
        assert_eq!(doc.crates[0].name, "serde");

        let out = serialize_markdown_notebook(&doc);
        let again = parse_markdown_notebook("a.md", &out);
        assert_eq!(again.dependencies, doc.dependencies);
        assert_eq!(again.crates, doc.crates);
        assert_eq!(serialize_markdown_notebook(&again), out);
    }

    #[test]
    fn reads_legacy_crates_frontmatter_into_unified_dependencies() {
        let src = "---\nkernelspec:\n  name: rust\nkernbook:\n  crates:\n  - name: tokio\n    version: '1.40'\n    features:\n    - full\n---\n\n```rust\nprintln!(\"hi\");\n```\n";
        let doc = parse_markdown_notebook("a.md", src);
        assert_eq!(doc.crates.len(), 1);
        assert_eq!(doc.dependencies.len(), 1);
        assert_eq!(doc.dependencies[0].language, DependencyLanguage::Rust);
        assert_eq!(doc.dependencies[0].name, "tokio");
        assert_eq!(doc.dependencies[0].features, ["full"]);
        assert!(doc.dependencies[0].default_features);
        // Re-serializing keeps the legacy mirror readable by older Kernbook builds.
        let out = serialize_markdown_notebook(&doc);
        assert!(out.contains("crates:"), "{out}");
        assert!(out.contains("dependencies:"), "{out}");
        assert!(out.contains("defaultFeatures: true"), "{out}");
        let again = parse_markdown_notebook("a.md", &out);
        assert_eq!(again.dependencies, doc.dependencies);
    }

    #[test]
    fn volatile_state_is_never_written() {
        let mut doc = parse_markdown_notebook("a.md", "```rust pinned background\nrun();\n```\n");
        if let Some(Cell::Code {
            execution_count, ..
        }) = doc.cells.first_mut()
        {
            *execution_count = Some(7);
        }
        let out = serialize_markdown_notebook(&doc);
        assert_eq!(out.matches('7').count(), 0, "{out}");
    }
}
