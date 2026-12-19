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

const MODE =
  "h-6 rounded-full px-2 text-[11px] text-on-surface-muted hover:bg-surface-hover hover:text-on-surface aria-pressed:bg-surface-hover aria-pressed:text-on-surface";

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
    <div className="min-h-6">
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
      <CellToolbar
        actions={{ ...actions, onDelete }}
        leading={
          <>
            <Button
              variant="ghost"
              data-testid="markdown-mode-split"
              aria-pressed={mode === "split"}
              onClick={(e) => {
                e.stopPropagation();
                setMode(mode === "split" ? "rich" : "split");
              }}
              className={MODE}
            >
              {t("mdcell.split")}
            </Button>
            <Button
              variant="ghost"
              data-testid="markdown-mode-toggle"
              aria-pressed={raw}
              // The label names the mode the button switches to, so it is also the accessible name.
              title={raw ? undefined : t("mdcell.rawToggle")}
              onClick={(e) => {
                e.stopPropagation();
                setMode(raw ? "rich" : "raw");
                setActive(raw);
              }}
              className={MODE}
            >
              {raw ? t("mdcell.rich") : t("mdcell.raw")}
            </Button>
            <span aria-hidden className="mx-0.5 h-4 w-px bg-divider" />
          </>
        }
      />
      {dragHandle && (
        <div className="absolute left-2 -top-4 z-10 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 motion-reduce:transition-none">
          {dragHandle}
        </div>
      )}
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
        // Double click (or Enter) opens the editor, so a single click can select text or focus the cell.
        <div
          tabIndex={0}
          title={t("mdcell.editHint")}
          onDoubleClick={() => setActive(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.target === e.currentTarget) {
              e.preventDefault();
              setActive(true);
            }
          }}
          className="cursor-text rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {preview}
        </div>
      )}
    </section>
  );
  return <CellContextMenu actions={{ ...actions, onDelete }}>{body}</CellContextMenu>;
}
