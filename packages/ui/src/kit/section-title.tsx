import type { ReactNode } from "react";

/** The small uppercase title over a group of rows, with an optional leading glyph and trailing content. */
export function SectionTitle({
  children,
  leading,
  trailing,
  as: Tag = "h2",
  id,
}: {
  children: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  as?: "h2" | "h3" | "h4";
  id?: string;
}) {
  const title = (
    <Tag id={id} className="flex min-w-0 items-center gap-1.5 type-overline text-on-surface-muted">
      {leading}
      {children}
    </Tag>
  );
  if (!trailing) return title;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
      {title}
      {trailing}
    </div>
  );
}
