import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "../../lib/utils";

/** A radio card: the whole card selects, Enter and Space included. */
export function ChoiceCard({
  selected,
  onSelect,
  icon,
  title,
  description,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect();
    }
  };
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        "flex cursor-pointer flex-col gap-3 rounded-card border bg-surface-card p-4 outline-none transition-[border-color,box-shadow,transform] duration-120 ease-out focus-visible:ring-3 focus-visible:ring-ring/50",
        selected
          ? "-translate-y-px border-primary shadow-[var(--qs-active-ring)]"
          : "border-divider hover:border-outline",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-[34px] shrink-0 items-center justify-center rounded-[9px] transition-colors duration-120 ease-out",
            selected ? "bg-primary-container text-on-primary-container" : "bg-surface-inset text-on-surface-variant",
          )}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-on-surface">{title}</p>
          <p className="text-xs text-on-surface-variant">{description}</p>
        </div>
        <span
          aria-hidden
          className={cn(
            "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors duration-120 ease-out",
            selected ? "border-primary bg-primary" : "border-outline",
          )}
        >
          {selected && <span className="size-1.5 rounded-full bg-on-primary" />}
        </span>
      </div>
      {children}
    </div>
  );
}

export function PathChip({ path, trailing, muted }: { path: string; trailing?: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-divider bg-surface-inset px-2.5 py-1.5 font-mono text-xs">
      <span title={path} className={cn("truncate", muted ? "text-on-surface-muted" : "text-on-surface")}>
        {path}
      </span>
      {trailing && <span className="shrink-0 text-on-surface-muted">{trailing}</span>}
    </div>
  );
}
