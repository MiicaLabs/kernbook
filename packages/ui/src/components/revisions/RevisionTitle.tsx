import { Pencil } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import { revisionLabel } from "../../lib/revisions";
import type { Revision } from "../../ports";
import { Button } from "../../kit";
import { Input } from "../../primitives/input";

/** The name of a revision, and a way to change it. */
export function RevisionTitle({ revision, path, onRenamed }: { revision: Revision; path: string; onRenamed: () => void }) {
  const { t } = useI18n();
  const transport = useTransport();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const label = revisionLabel(revision, t);
  if (!editing) {
    return (
      <div className="flex min-w-0 items-center gap-1.5">
        <h2 data-testid="revision-title" className="min-w-0 truncate type-lead font-semibold text-on-surface">
          {label}
        </h2>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("revisions.rename")}
          data-testid="revision-rename"
          className="text-on-surface-muted hover:text-primary"
          onClick={() => {
            setDraft(revision.title ?? "");
            setEditing(true);
          }}
        >
          <Pencil aria-hidden />
        </Button>
      </div>
    );
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        transport.renameRevision(path, revision.id, draft).then(
          () => {
            setEditing(false);
            onRenamed();
          },
          (err) => toast.error(String(err)),
        );
      }}
    >
      <Input
        autoFocus
        data-testid="revision-rename-input"
        aria-label={t("revisions.rename")}
        placeholder={t("revisions.namePlaceholder")}
        value={draft}
        maxLength={120}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        className="h-8 w-64 type-body"
      />
      <Button type="submit" size="pill">
        {t("revisions.saveName")}
      </Button>
    </form>
  );
}
