import { Suspense, lazy, useState, type ReactNode } from "react";
import { useI18n } from "../../i18n";
import { usePreferences } from "../../lib/preferences-context";
import { Button } from "../../primitives/button";
import { Textarea } from "../../primitives/textarea";
import { StaticMarkdown } from "./StaticMarkdown";
import { SplitEditor } from "./SplitEditor";
import { CellContextMenu, CellToolbar, type CellActions } from "../cells/CellActions";
import type { CodeCellLanguage } from "./slash-items";
import "./markdown.css";

// The editor and its ProseMirror runtime load only when a note is first activated.
const RichEditor = lazy(() => import("./RichEditor"));

const ACTION =
  "h-6 rounded-full px-2 text-[11px] text-on-surface-muted hover:bg-surface-hover hover:text-on-surface";

/** A Markdown note: a static preview until activated, then a live block editor or the raw `.md` source. */
export function MarkdownCell({
  source,
  startEditing = false,
  onChange,
  onDelete,
  onInsertCodeCell,
  dragHandle,
  actions,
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
  /** Menu and toolbar actions from the notebook; delete comes from `onDelete`. */
  actions?: Omit<CellActions, "onDelete">;
}) {
  const { t } = useI18n();
  const { defaultMarkdownMode } = usePreferences();
  const [active, setActive] = useState(startEditing);
  // A new note opens in the editor; an existing one follows the default mode of the preferences.
  const [mode, setMode] = useState<"rich" | "split" | "raw">(defaultMarkdownMode === "raw" ? "raw" : "rich");
  const raw = mode === "raw";

  const preview = (
    <div className="max-w-prose min-h-6">
      {source.trim() ? (
        <StaticMarkdown source={source} />
      ) : (
        <p className="text-[13px] text-on-surface-muted">{t("mdcell.empty")}</p>
      )}
    </div>
  );

  const body = (
    <section
      data-testid="markdown-cell"
      className="group/cell group relative px-2"
      onBlur={(e) => {
        const next = e.relatedTarget;
        const inside = next instanceof Element && (e.currentTarget.contains(next) || next.closest("[data-markdown-floating]"));
        if (!inside && document.hasFocus()) setActive(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) setActive(false);
      }}
    >
      <CellToolbar actions={{ ...actions, onDelete }} />
      <div className="absolute left-2 right-[17rem] -top-4 z-10 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 motion-reduce:transition-none">
        {dragHandle}
        <span className="flex-1" />
        <Button
          variant="ghost"
          data-testid="markdown-mode-split"
          aria-pressed={mode === "split"}
          onClick={() => setMode(mode === "split" ? "rich" : "split")}
          className={`${ACTION} aria-pressed:text-primary`}
        >
          {t("mdcell.split")}
        </Button>
        <Button
          variant="ghost"
          data-testid="markdown-mode-toggle"
          // The visible label names the mode the button switches to, so it is also the accessible name.
          title={raw ? undefined : t("mdcell.rawToggle")}
          onClick={() => {
            setMode(raw ? "rich" : "raw");
            setActive(raw);
          }}
          className={ACTION}
        >
          {raw ? t("mdcell.rich") : t("mdcell.raw")}
        </Button>
        {!active && mode === "rich" && (
          <Button variant="ghost" onClick={() => setActive(true)} className={ACTION}>
            {t("mdcell.edit")}
          </Button>
        )}
      </div>
      {mode === "split" ? (
        <SplitEditor
          value={source}
          onChange={onChange}
          onClose={() => {
            setMode("rich");
            setActive(false);
          }}
        />
      ) : raw ? (
        <Textarea
          value={source}
          placeholder={t("mdcell.rawPlaceholder")}
          aria-label={t("mdcell.rawAriaLabel")}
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
  return <CellContextMenu actions={{ ...actions, onDelete }}>{body}</CellContextMenu>;
}
