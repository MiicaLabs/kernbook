import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n";
import { revisionLabel } from "../../lib/revisions";
import type { Revision } from "../../ports";
import { Button } from "../../primitives/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "../../primitives/command";
import { Popover, PopoverContent, PopoverTrigger } from "../../primitives/popover";
import { RevisionBadges } from "./RevisionBadges";

/** Chooses the revision the selected one is compared with, from a searchable list. */
export function RevisionPicker({
  revisions,
  selected,
  exclude,
  emptyLabel,
  onSelect,
}: {
  revisions: Revision[];
  selected: Revision | undefined;
  /** The revision being looked at: comparing it with itself shows nothing. */
  exclude: number;
  /** What the button says while nothing is chosen. */
  emptyLabel: string;
  onSelect: (id: number) => void;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const date = (ts: number) => new Date(ts * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            role="combobox"
            aria-expanded={open}
            aria-label={t("revisions.compareWith")}
            data-testid="revision-base-picker"
            className="h-8 max-w-64 min-w-0 justify-between gap-2 rounded-full border-divider bg-surface-card px-3.5 text-[12px] font-normal"
          />
        }
      >
        <span className="truncate">{selected ? `${revisionLabel(selected, t)} · ${date(selected.createdAt)}` : emptyLabel}</span>
        <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-on-surface-muted" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <Command
          // The search covers the words shown, not the internal value of the item.
          filter={(value, search) => (value.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)}
        >
          <CommandInput placeholder={t("revisions.searchPlaceholder")} />
          <CommandList>
            <CommandEmpty>{t("revisions.noMatch")}</CommandEmpty>
            {revisions
              .filter((r) => r.id !== exclude)
              .map((r) => {
                const label = revisionLabel(r, t);
                return (
                  <CommandItem
                    key={r.id}
                    value={`${label} ${r.source} ${r.gitCommitOid ?? ""} ${r.id}`}
                    data-testid={`revision-base-${r.id}`}
                    onSelect={() => {
                      onSelect(r.id);
                      setOpen(false);
                    }}
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-[13px]">{label}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-muted">
                        {date(r.createdAt)}
                        <RevisionBadges revision={r} />
                      </span>
                    </div>
                    {selected?.id === r.id && <Check aria-hidden className="size-4 shrink-0 text-primary" />}
                  </CommandItem>
                );
              })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

