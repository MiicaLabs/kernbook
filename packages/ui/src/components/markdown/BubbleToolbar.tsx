import { useState } from "react";
import type { Editor } from "@tiptap/core";
import { BubbleMenu } from "@tiptap/react/menus";
import { useEditorState } from "@tiptap/react";
import { Bold, Code, Italic, Link2, Strikethrough } from "lucide-react";
import { useI18n, type TranslationKey } from "../../i18n";
import { modKey } from "../../lib/platform";
import { Button } from "../../primitives/button";
import { Input } from "../../primitives/input";
import { Toggle } from "../../primitives/toggle";
import { isHttpUrl } from "./sanitize";

type Block = "paragraph" | "h1" | "h2" | "h3" | "quote";

const BLOCKS: { value: Block; label: TranslationKey }[] = [
  { value: "paragraph", label: "bubble.paragraph" },
  { value: "h1", label: "slash.h1" },
  { value: "h2", label: "slash.h2" },
  { value: "h3", label: "slash.h3" },
  { value: "quote", label: "slash.quote" },
];

const currentBlock = (editor: Editor): Block => {
  if (editor.isActive("blockquote")) return "quote";
  for (const level of [1, 2, 3] as const) if (editor.isActive("heading", { level })) return `h${level}`;
  return "paragraph";
};

function turnInto(editor: Editor, block: Block) {
  const chain = editor.chain().focus();
  if (block === "quote") chain.setParagraph().setBlockquote().run();
  else if (block === "paragraph") chain.unsetBlockquote().setParagraph().run();
  else chain.unsetBlockquote().setHeading({ level: Number(block[1]) as 1 | 2 | 3 }).run();
}

/** Floating toolbar over a text selection: marks, link and block type. */
export function BubbleToolbar({ editor, linkRequest }: { editor: Editor; linkRequest: number }) {
  const { t } = useI18n();
  const [editingLink, setEditingLink] = useState(false);
  const [href, setHref] = useState("");
  const [shownRequest, setShownRequest] = useState(linkRequest);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      link: e.isActive("link"),
      block: currentBlock(e),
    }),
  });

  const openLink = () => {
    setHref((editor.getAttributes("link").href as string | undefined) ?? "");
    setEditingLink(true);
  };

  // A new Mod-K request from the cell opens the link field once.
  if (shownRequest !== linkRequest) {
    setShownRequest(linkRequest);
    openLink();
  }

  const valid = isHttpUrl(href);

  const applyLink = () => {
    if (!valid) return;
    editor.chain().focus().extendMarkRange("link").setLink({ href: href.trim() }).run();
    setEditingLink(false);
  };

  const removeLink = () => {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    setEditingLink(false);
  };

  const marks = [
    { key: "bold", label: t("bubble.bold"), Icon: Bold, run: () => editor.chain().focus().toggleBold().run() },
    { key: "italic", label: t("bubble.italic"), Icon: Italic, run: () => editor.chain().focus().toggleItalic().run() },
    { key: "strike", label: t("bubble.strike"), Icon: Strikethrough, run: () => editor.chain().focus().toggleStrike().run() },
    { key: "code", label: t("bubble.code"), Icon: Code, run: () => editor.chain().focus().toggleCode().run() },
  ] as const;

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 8 }}
      shouldShow={({ editor: e, state: s }) => e.isEditable && !s.selection.empty && !e.isActive("codeBlock")}
      data-testid="markdown-bubble-menu"
      data-markdown-floating=""
      role="toolbar"
      aria-label={t("bubble.ariaLabel")}
      // Keeps the editor selection while a toolbar control is pressed; the link field still takes focus.
      onMouseDown={(e) => {
        if (!(e.target instanceof Element && e.target.closest("input,select"))) e.preventDefault();
      }}
      className="flex items-center gap-0.5 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
    >
      {editingLink ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
        >
          <Input
            autoFocus
            type="url"
            value={href}
            aria-label={t("bubble.linkAddress")}
            aria-invalid={href !== "" && !valid}
            placeholder="https://"
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setEditingLink(false);
                editor.commands.focus();
              }
            }}
            className="h-7 w-52 text-[12px]"
          />
          <Button type="submit" size="xs" disabled={!valid}>
            {t("bubble.apply")}
          </Button>
          {state.link && (
            <Button type="button" size="xs" variant="ghost" onClick={removeLink}>
              {t("bubble.remove")}
            </Button>
          )}
        </form>
      ) : (
        <>
          <select
            aria-label={t("bubble.turnInto")}
            value={state.block}
            onChange={(e) => turnInto(editor, e.target.value as Block)}
            className="h-7 rounded-md bg-transparent px-1 text-[12px] text-on-surface outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {BLOCKS.map((b) => (
              <option key={b.value} value={b.value}>
                {t(b.label)}
              </option>
            ))}
          </select>
          {marks.map(({ key, label, Icon, run }) => (
            <Toggle key={key} size="sm" pressed={state[key]} onPressedChange={run} aria-label={label} title={label}>
              <Icon aria-hidden />
            </Toggle>
          ))}
          <Toggle size="sm" pressed={state.link} onPressedChange={openLink} aria-label={t("bubble.link")} title={t("bubble.linkHint", { shortcut: `${modKey()}+K` })}>
            <Link2 aria-hidden />
          </Toggle>
        </>
      )}
    </BubbleMenu>
  );
}
