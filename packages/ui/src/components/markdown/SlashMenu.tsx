import { forwardRef, useEffect, useId, useImperativeHandle, useState } from "react";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import { slashHint, slashLabel, type SlashItem } from "./slash-items";

export interface SlashMenuHandle {
  /** Returns true when the key was consumed by the menu. */
  onKeyDown: (event: KeyboardEvent) => boolean;
}

interface Props {
  items: SlashItem[];
  onSelect: (item: SlashItem) => void;
  /** The editor element that keeps the focus: it points assistive tech at the highlighted option. */
  owner?: HTMLElement;
}

/** The `/` block picker: a listbox navigated with the arrow keys while focus stays in the editor. */
export const SlashMenu = forwardRef<SlashMenuHandle, Props>(function SlashMenu({ items, onSelect, owner }, ref) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(0);
  const listId = useId();

  useEffect(() => setSelected(0), [items]);

  useImperativeHandle(
    ref,
    () => ({
      onKeyDown: (event) => {
        if (items.length === 0) return false;
        if (event.key === "ArrowDown") setSelected((i) => (i + 1) % items.length);
        else if (event.key === "ArrowUp") setSelected((i) => (i - 1 + items.length) % items.length);
        else if (event.key === "Enter" || event.key === "Tab") onSelect(items[Math.min(selected, items.length - 1)]);
        else return false;
        return true;
      },
    }),
    [items, selected, onSelect],
  );

  const active = items[selected];
  const activeId = active ? `${listId}-${active.id}` : undefined;

  // aria-activedescendant only counts on the focused element, which is the editor, not the listbox.
  useEffect(() => {
    if (!owner) return;
    owner.setAttribute("aria-controls", listId);
    if (activeId) owner.setAttribute("aria-activedescendant", activeId);
    else owner.removeAttribute("aria-activedescendant");
    return () => ["aria-controls", "aria-activedescendant"].forEach((name) => owner.removeAttribute(name));
  }, [owner, listId, activeId]);

  return (
    <div
      id={listId}
      data-testid="markdown-slash-menu"
      role="listbox"
      aria-label={t("slash.ariaLabel")}
      onMouseDown={(e) => e.preventDefault()}
      className="max-h-72 w-64 overflow-y-auto rounded-lg bg-popover p-1 type-body-lg text-popover-foreground shadow-md ring-1 ring-foreground/10"
    >
      {items.length === 0 ? (
        <p className="px-2 py-1.5 type-label text-on-surface-muted">{t("slash.none")}</p>
      ) : (
        items.map((item, index) => (
          <button
            key={item.id}
            id={`${listId}-${item.id}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={index === selected}
            data-testid={`slash-item-${item.id}`}
            onMouseEnter={() => setSelected(index)}
            onClick={() => onSelect(item)}
            className={cn(
              "flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left outline-none",
              index === selected && "bg-accent text-accent-foreground",
            )}
          >
            <span className="type-body font-medium">{slashLabel(item, t)}</span>
            <span className="type-caption text-on-surface-muted">{slashHint(item, t)}</span>
          </button>
        ))
      )}
    </div>
  );
});
