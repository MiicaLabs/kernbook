import { MoreHorizontal } from "lucide-react";
import type { WorkspaceEntryKind } from "../../../ports";
import { Button } from "../../../kit";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../primitives/dropdown-menu";
import { useI18n } from "../../../i18n";
import { NameInput } from "./NameInput";

/** The tree's heading: the workspace name, its inline rename and the root actions menu. */
export function TreeRootHeader({
  root,
  rootName,
  description,
  renaming,
  onStartRename,
  onCancelRename,
  onCommitRename,
  onNew,
}: {
  root: string;
  rootName: string;
  description?: string | null;
  renaming: boolean;
  /** Without it the menu has no Rename. */
  onStartRename?: () => void;
  onCancelRename: () => void;
  onCommitRename: (name: string) => void;
  onNew: (kind: WorkspaceEntryKind) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="group/root flex items-center gap-1 px-3 pt-3 pb-1.5" title={description ? `${description}\n${root}` : root}>
      {renaming ? (
        <NameInput
          initial={rootName}
          label={t("tree.rename", { name: rootName })}
          testId="tree-root-rename-input"
          problem={() => null}
          onCancel={onCancelRename}
          onCommit={onCommitRename}
        />
      ) : (
        <h2 className="min-w-0 flex-1 truncate type-overline text-on-surface-muted">
          <span className="sr-only">{t("tree.filesLabel")}</span>
          {rootName}
        </h2>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          data-testid="tree-root-menu"
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t("tree.actionsFor", { name: rootName })}
              className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover/root:opacity-100 data-popup-open:opacity-100"
            />
          }
        >
          <MoreHorizontal className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem data-testid="tree-root-menu-new-notebook" onClick={() => onNew("notebook")}>
            {t("tree.newNotebook")}
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="tree-root-menu-new-folder" onClick={() => onNew("folder")}>
            {t("tree.newFolder")}
          </DropdownMenuItem>
          {onStartRename && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem data-testid="tree-root-menu-rename" onClick={onStartRename}>
                {t("tree.renameAction")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
