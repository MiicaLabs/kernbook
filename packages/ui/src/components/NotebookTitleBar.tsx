import { useState } from "react";
import { Star } from "lucide-react";
import { useI18n } from "../i18n";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";

/**
 * The open notebook's name, renamed inline with a click, its favorite star and its save state.
 * A draft (no file yet) has nothing to rename or star.
 */
export function NotebookTitleBar({
  name,
  saved,
  dirty,
  favorite,
  onToggleFavorite,
  onRename,
}: {
  /** File name with its `.md`, or the untitled label for a draft. */
  name: string;
  /** The notebook has a file on disk. */
  saved: boolean;
  dirty: boolean;
  favorite: boolean;
  onToggleFavorite: () => void;
  /** Renames the file; rejects with the host's message when the name is refused. */
  onRename: (newName: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);

  const commit = async () => {
    const next = editing?.trim();
    setEditing(null);
    if (!next || next === name) return;
    await onRename(next).catch(() => {});
  };

  return (
    <div data-testid="notebook-title-bar" className="mx-auto mb-4 flex max-w-[860px] items-center gap-2">
      {editing !== null ? (
        <Input
          autoFocus
          value={editing}
          aria-label={t("title.rename")}
          onChange={(e) => setEditing(e.target.value)}
          onFocus={(e) => e.currentTarget.setSelectionRange(0, Math.max(0, editing.lastIndexOf(".md")) || editing.length)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") void commit();
            if (e.key === "Escape") setEditing(null);
          }}
          className="h-9 max-w-md text-[20px] font-semibold tracking-[-0.01em]"
        />
      ) : (
        <button
          type="button"
          disabled={!saved}
          title={saved ? t("title.renameHint") : undefined}
          onClick={() => setEditing(name)}
          className="min-w-0 truncate rounded-md px-1 text-left text-[20px] font-semibold tracking-[-0.01em] text-on-surface enabled:hover:bg-surface-hover"
        >
          {name}
        </button>
      )}
      {saved && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-pressed={favorite}
          aria-label={favorite ? t("title.unfavorite") : t("title.favorite")}
          onClick={onToggleFavorite}
          className="text-on-surface-muted hover:text-on-surface aria-pressed:text-amber"
        >
          <Star className={favorite ? "fill-current" : undefined} />
        </Button>
      )}
      <span className="ml-1 text-[13px] text-on-surface-muted">
        {!saved || dirty ? t("app.unsaved") : t("title.savedLocally")}
      </span>
    </div>
  );
}
