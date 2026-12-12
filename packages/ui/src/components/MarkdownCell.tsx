import { createElement, useEffect, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "../primitives/button";
import { Textarea } from "../primitives/textarea";

// react-markdown renders to React elements and drops raw HTML, so no markup is injected as a string.
// `node` (the syntax-tree node) is not a DOM attribute and is dropped before spreading.
const styled =
  (tag: keyof React.JSX.IntrinsicElements, className: string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ({ node: _node, ...props }: any) =>
    createElement(tag, { ...props, className });

const COMPONENTS: Components = {
  h1: styled("h1", "text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface mt-1 mb-2"),
  h2: styled("h2", "text-[19px] leading-7 font-semibold tracking-[-0.2px] text-on-surface mt-3 mb-1.5"),
  h3: styled("h3", "text-[16px] leading-6 font-semibold text-on-surface mt-2 mb-1"),
  p: styled("p", "text-[14px] leading-[22px] text-on-surface-variant my-1.5"),
  ul: styled("ul", "list-disc pl-5 my-1.5 text-[14px] leading-[22px] text-on-surface-variant"),
  ol: styled("ol", "list-decimal pl-5 my-1.5 text-[14px] leading-[22px] text-on-surface-variant"),
  blockquote: styled("blockquote", "border-l-2 border-outline pl-3 my-2 text-on-surface-variant italic"),
  a: ({ node: _node, ...props }) => (
    <a {...props} className="text-primary underline underline-offset-2" target="_blank" rel="noreferrer noopener" />
  ),
  // Fenced blocks arrive as <pre><code class="language-x">; only inline code gets the pill.
  code: ({ node: _node, className, ...props }) => (
    <code
      {...props}
      className={
        className
          ? `font-mono text-[12px] ${className}`
          : "font-mono text-[12px] px-1 py-0.5 rounded-[4px] bg-surface-inset text-on-surface"
      }
    />
  ),
  pre: styled("pre", "font-mono text-[12px] leading-relaxed my-2 p-3 rounded-[10px] bg-surface-inset border border-divider overflow-x-auto"),
  table: ({ node: _node, ...props }) => (
    <div className="my-2 overflow-x-auto">
      <table {...props} className="border-collapse text-[13px] text-on-surface-variant" />
    </div>
  ),
  th: styled("th", "px-3 py-1 text-left font-medium text-on-surface border-b border-divider"),
  td: styled("td", "px-3 py-1 border-b border-divider/60"),
};

const ACTION =
  "h-auto rounded-full px-2 py-0.5 text-[11px] text-on-surface-muted hover:bg-surface-hover hover:text-on-surface";

/** A Markdown note: rendered preview by default, a textarea while editing. */
export function MarkdownCell({
  source,
  startEditing = false,
  onChange,
  onDelete,
}: {
  source: string;
  /** Open straight in edit mode (a note just added). */
  startEditing?: boolean;
  onChange: (source: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(startEditing);
  const area = useRef<HTMLTextAreaElement>(null);

  const fit = () => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  useEffect(() => {
    const el = area.current;
    if (!editing || !el) return;
    fit();
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  return (
    <section className="group relative px-2" onDoubleClick={() => setEditing(true)}>
      {editing ? (
        <Textarea
          ref={area}
          value={source}
          placeholder="Write notes in Markdown…"
          aria-label="Markdown note"
          onChange={(e) => {
            onChange(e.target.value);
            fit();
          }}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape" || (e.shiftKey && e.key === "Enter")) {
              e.preventDefault();
              setEditing(false);
            }
          }}
          className="field-sizing-fixed resize-none overflow-hidden min-h-12 font-mono text-[13px] leading-relaxed bg-surface-inset"
        />
      ) : (
        <>
          <div className="max-w-prose min-h-6">
            {source.trim() ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
                {source}
              </ReactMarkdown>
            ) : (
              <p className="text-[13px] text-on-surface-muted">Empty note — double-click to edit</p>
            )}
          </div>
          <div className="absolute right-2 top-0 flex gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <Button variant="ghost" onClick={() => setEditing(true)} className={ACTION}>
              Edit
            </Button>
            <Button variant="ghost" onClick={onDelete} className={`${ACTION} hover:text-on-error-container`}>
              Delete
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
