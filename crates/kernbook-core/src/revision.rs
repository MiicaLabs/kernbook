//! What changed between two saves of a notebook, as counts the interface turns into a sentence in the
//! user's language. Nothing here is text meant for display.

use crate::markdown::parse_markdown_notebook;
use crate::{Cell, NotebookDocument};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// The change a revision brought over the one before it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeSummary {
    /// The first revision of the notebook: there is nothing to compare with.
    pub first: bool,
    pub cells_added: u32,
    pub cells_removed: u32,
    pub cells_edited: u32,
    /// The package list changed.
    pub packages: bool,
    /// The default kernel changed.
    pub kernel: bool,
    /// Same cells and packages, different text: spacing, front matter or the like.
    pub other: bool,
}

type CellKey = (&'static str, String, String);

fn cell_key(cell: &Cell) -> CellKey {
    match cell {
        Cell::Markdown { source, .. } => ("markdown", String::new(), source.trim().to_owned()),
        Cell::Code {
            language, source, ..
        } => ("code", language.clone(), source.trim().to_owned()),
    }
}

/// Cells of `new` with no equal cell in `old`, and the other way round: each unmatched pair is one edit.
fn cell_changes(old: &NotebookDocument, new: &NotebookDocument) -> (u32, u32, u32) {
    let mut left: HashMap<CellKey, u32> = HashMap::new();
    for cell in &old.cells {
        *left.entry(cell_key(cell)).or_default() += 1;
    }
    let mut added = Vec::new();
    for cell in &new.cells {
        let key = cell_key(cell);
        match left.get_mut(&key) {
            Some(n) if *n > 0 => *n -= 1,
            _ => added.push(key),
        }
    }
    let removed: Vec<CellKey> = left
        .into_iter()
        .flat_map(|(key, n)| std::iter::repeat_n(key, n as usize))
        .collect();
    // An edit keeps the kind of cell and its language; anything else is an add plus a remove.
    let mut pool: HashMap<(&'static str, String), u32> = HashMap::new();
    for (kind, language, _) in &removed {
        *pool.entry((kind, language.clone())).or_default() += 1;
    }
    let mut edited = 0;
    for (kind, language, _) in &added {
        if let Some(n) = pool.get_mut(&(*kind, language.clone()))
            && *n > 0
        {
            *n -= 1;
            edited += 1;
        }
    }
    let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);
    (
        count(added.len()) - edited,
        count(removed.len()) - edited,
        edited,
    )
}

/// How `new` differs from `old`, the text of the previous revision (none for the first one).
pub fn summarize_change(old: Option<&str>, new: &str) -> ChangeSummary {
    let Some(old_text) = old else {
        return ChangeSummary {
            first: true,
            ..ChangeSummary::default()
        };
    };
    let old_doc = parse_markdown_notebook("", old_text);
    let new_doc = parse_markdown_notebook("", new);
    let (cells_added, cells_removed, cells_edited) = cell_changes(&old_doc, &new_doc);
    let packages = old_doc.dependencies != new_doc.dependencies;
    let kernel = old_doc.default_kernel != new_doc.default_kernel;
    let other =
        cells_added + cells_removed + cells_edited == 0 && !packages && !kernel && old_text != new;
    ChangeSummary {
        first: false,
        cells_added,
        cells_removed,
        cells_edited,
        packages,
        kernel,
        other,
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    const BASE: &str = "# Title\n\n```python\nprint(1)\n```\n\n```rust\n1 + 1\n```\n";

    #[test]
    fn the_first_revision_has_nothing_to_compare_with() {
        let s = summarize_change(None, BASE);
        assert!(s.first);
        assert_eq!(s.cells_added + s.cells_removed + s.cells_edited, 0);
    }

    #[test]
    fn an_identical_text_changes_nothing() {
        let s = summarize_change(Some(BASE), BASE);
        assert_eq!(s, ChangeSummary::default());
    }

    #[test]
    fn an_edited_cell_counts_once_not_as_an_add_and_a_remove() {
        let edited = BASE.replace("print(1)", "print(2)");
        let s = summarize_change(Some(BASE), &edited);
        assert_eq!((s.cells_added, s.cells_removed, s.cells_edited), (0, 0, 1));
    }

    #[test]
    fn added_and_removed_cells_are_counted() {
        let more = format!("{BASE}\n```go\nfmt.Println(1)\n```\n");
        let s = summarize_change(Some(BASE), &more);
        assert_eq!((s.cells_added, s.cells_removed, s.cells_edited), (1, 0, 0));
        let s = summarize_change(Some(&more), BASE);
        assert_eq!((s.cells_added, s.cells_removed, s.cells_edited), (0, 1, 0));
    }

    #[test]
    fn spacing_only_changes_are_reported_as_other() {
        let spaced = format!("{BASE}\n\n\n");
        let s = summarize_change(Some(BASE), &spaced);
        assert!(s.other, "{s:?}");
    }
}
