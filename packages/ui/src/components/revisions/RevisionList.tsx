import { Search } from "lucide-react";
import { useI18n } from "../../i18n";
import type { Revision } from "../../ports";
import { Input } from "../../primitives/input";
import { ScrollArea } from "../../primitives/scroll-area";
import { RevisionItem } from "./RevisionItem";

/** The searchable list of saves, newest first. */
export function RevisionList({
  visible,
  headId,
  selectedId,
  query,
  onQueryChange,
  onSelect,
}: {
  visible: Revision[];
  headId: number | undefined;
  selectedId: number | undefined;
  query: string;
  onQueryChange: (query: string) => void;
  onSelect: (id: number) => void;
}) {
  const { t } = useI18n();
  return (
    <section aria-label={t("revisions.list")} className="flex min-h-0 flex-col gap-3">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-on-surface-muted" />
        <Input
          data-testid="revision-search"
          aria-label={t("revisions.search")}
          placeholder={t("revisions.search")}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className="h-8 bg-surface-inset pl-8 type-body"
        />
      </div>
      {/* Above the diff on a narrow window the list keeps a short cap (on the viewport: the root's height does not bound it); beside it, the list takes the column's height. */}
      <ScrollArea className="min-h-0 flex-1 max-lg:[&>[data-slot=scroll-area-viewport]]:max-h-48">
        <ol data-testid="revision-list" className="flex flex-col gap-0.5 pr-2">
          {visible.map((r) => (
            <RevisionItem key={r.id} revision={r} head={r.id === headId} selected={r.id === selectedId} onSelect={() => onSelect(r.id)} />
          ))}
          {visible.length === 0 && <li className="px-3 py-2 type-body text-on-surface-muted">{t("revisions.noMatch")}</li>}
        </ol>
      </ScrollArea>
    </section>
  );
}
