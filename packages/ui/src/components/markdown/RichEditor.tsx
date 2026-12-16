import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import { BubbleToolbar } from "./BubbleToolbar";
import { createExtensions } from "./extensions";
import { isHttpUrl, sanitizeHtml, tidyMarkdown } from "./sanitize";
import type { CodeCellLanguage } from "./slash-items";

// Plain-text clipboard content that reads as Markdown rather than prose.
const LOOKS_LIKE_MARKDOWN = /^(?:#{1,6} |[-*+] |\d+\. |> |```|\|.+\|)|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/m;

interface Props {
  value: string;
  onChange: (markdown: string) => void;
  onInsertCodeCell?: (language: CodeCellLanguage) => void;
}

/** The live block editor: Tiptap over a Markdown string, saved back as GFM. */
export default function RichEditor({ value, onChange, onInsertCodeCell }: Props) {
  const { openExternalUrl } = useTransport();
  const { t, locale } = useI18n();
  const translate = useRef(t);
  const insertCodeCell = useRef(onInsertCodeCell);
  const emit = useRef(onChange);
  const lastEmitted = useRef(value);
  const instance = useRef<Editor | null>(null);
  const [linkRequest, setLinkRequest] = useState(0);

  useEffect(() => {
    insertCodeCell.current = onInsertCodeCell;
    emit.current = onChange;
    translate.current = t;
  });

  const editor = useEditor({
    extensions: createExtensions(() => insertCodeCell.current, () => translate.current),
    content: value,
    contentType: "markdown",
    autofocus: "end",
    editorProps: {
      attributes: { class: "kb-prose", role: "textbox", "aria-multiline": "true", "aria-label": t("editor.ariaLabel") },
      transformPastedHTML: sanitizeHtml,
      handlePaste: (_view, event) => {
        const data = event.clipboardData;
        const text = data?.getData("text/plain") ?? "";
        if (!data || data.getData("text/html") || !LOOKS_LIKE_MARKDOWN.test(text)) return false;
        event.preventDefault();
        return instance.current?.commands.insertContent(text, { contentType: "markdown" }) ?? false;
      },
    },
    onCreate: ({ editor: e }) => {
      instance.current = e;
    },
    onUpdate: ({ editor: e }) => {
      lastEmitted.current = tidyMarkdown(e.getMarkdown());
      emit.current(lastEmitted.current);
    },
  });

  // A value that did not come from this editor (a file reload, the raw view) replaces the document.
  useEffect(() => {
    if (editor && value !== lastEmitted.current) {
      lastEmitted.current = value;
      editor.commands.setContent(value, { contentType: "markdown", emitUpdate: false });
    }
  }, [editor, value]);

  // The placeholder is a decoration: an empty transaction redraws it in the new language without touching the document.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dom.setAttribute("aria-label", translate.current("editor.ariaLabel"));
    editor.view.dispatch(editor.state.tr);
  }, [editor, locale]);

  if (!editor) return null;

  return (
    <div
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          setLinkRequest((n) => n + 1);
        }
      }}
      onClick={(e) => {
        const anchor = e.target instanceof Element ? e.target.closest("a[href]") : null;
        if (!anchor) return;
        e.preventDefault();
        const href = anchor.getAttribute("href") ?? "";
        if ((e.metaKey || e.ctrlKey) && isHttpUrl(href)) void openExternalUrl(href);
      }}
    >
      <EditorContent editor={editor} />
      <BubbleToolbar editor={editor} linkRequest={linkRequest} />
    </div>
  );
}
