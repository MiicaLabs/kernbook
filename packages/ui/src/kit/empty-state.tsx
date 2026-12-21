import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../primitives/empty";

/** Nothing to show yet: an icon, an optional title, one line of explanation and an optional action. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  "data-testid": testId,
}: {
  icon?: LucideIcon;
  title?: ReactNode;
  description: ReactNode;
  action?: ReactNode;
  "data-testid"?: string;
}) {
  return (
    <Empty data-testid={testId} className="border border-divider">
      <EmptyHeader>
        {Icon && (
          <EmptyMedia variant="icon">
            <Icon aria-hidden />
          </EmptyMedia>
        )}
        {title && <EmptyTitle className="type-body-lg">{title}</EmptyTitle>}
        <EmptyDescription className="type-body">{description}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}
