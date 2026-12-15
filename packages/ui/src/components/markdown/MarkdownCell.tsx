import { Suspense, lazy, useState, type ReactNode } from "react";
import { Button } from "../../primitives/button";
import { Textarea } from "../../primitives/textarea";
import { StaticMarkdown } from "./StaticMarkdown";
import type { CodeCellLanguage } from "./slash-items";
import "./markdown.css";

// The editor and its ProseMirror runtime load only when a note is first activated.
const RichEditor = lazy(() => import("./RichEditor"));

const ACTION =
  "h-auto rounded-full px-2 py-0.5 text-[11px] text-on-surface-muted hover:bg-surface-hover hover:text-on-surface";

/** A Markdown note: a static preview until activated, then a live block editor or the raw `.md` source. */
export function MarkdownCell({
  source,
  startEditing = false,
  onChange,
  onDelete,
  onInsertCodeCell,
  dragHandle,
}: {
  source: string;
  /** Open straight in the editor (a note just added). */
  startEditing?: boolean;
  onChange: (source: string) => void;
  onDelete: () => void;
  /** Adds a code cell below this note; the slash menu hides its code-cell entries without it. */
  onInsertCodeCell?: (language: CodeCellLanguage) => void;
  /** Rendered at the start of the cell header. */
  dragHandle?: ReactNode;
}) {
  const [active, setActive] = useState(startEditing);
  const [raw, setRaw] = useState(false);

  const preview = (
    <div className="max-w-prose min-h-6">
      {source.trim() ? (
        <StaticMarkdown source={source} />
      ) : (
        <p className="text-[13px] text-on-surface-muted">Empty note — click to edit</p>
      )}
    </div>
  );

  return (
    <section
      className="group relative px-2"
      onBlur={(e) => {
        const next = e.relatedTarget;
        const inside = next instanceof Element && (e.currentTarget.contains(next) || next.closest("[data-markdown-floating]"));
        if (!inside && document.hasFocus()) setActive(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) setActive(false);
      }}
    >
      <div className="absolute inset-x-2 -top-4 z-10 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 motion-reduce:transition-none">
        {dragHandle}
        <span className="flex-1" />
        <Button
          variant="ghost"
          data-testid="markdown-mode-toggle"
          aria-pressed={raw}
          aria-label="Edit as raw Markdown"
          onClick={() => {
            setRaw(!raw);
            setActive(raw);
          }}
          className={ACTION}
        >
          {raw ? "Rich" : "Raw .md"}
        </Button>
        {!active && !raw && (
          <Button variant="ghost" onClick={() => setActive(true)} className={ACTION}>
            Edit
          </Button>
        )}
        <Button variant="ghost" onClick={onDelete} className={`${ACTION} hover:text-on-error-container`}>
          Delete
        </Button>
      </div>
      {raw ? (
        <Textarea
          value={source}
          placeholder="Write notes in Markdown…"
          aria-label="Markdown source"
          onChange={(e) => onChange(e.target.value)}
          className="min-h-12 font-mono text-[13px] leading-relaxed bg-surface-inset"
        />
      ) : active ? (
        <Suspense fallback={preview}>
          <RichEditor value={source} onChange={onChange} onInsertCodeCell={onInsertCodeCell} />
        </Suspense>
      ) : (
        <div onClick={() => setActive(true)} className="cursor-text">
          {preview}
        </div>
      )}
    </section>
  );
}
