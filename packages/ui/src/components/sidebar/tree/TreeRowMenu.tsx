import { Folder, MoreHorizontal } from "lucide-react";
import type { WorkspaceEntryKind, WorkspaceTreeNode } from "../../../ports";
import { Button } from "../../../kit";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../../primitives/dropdown-menu";
import { useI18n } from "../../../i18n";
import type { FolderRow } from "./tree-helpers";

export interface MoveTarget extends FolderRow {
  disabled: boolean;
}

/** The actions menu of one entry: new notebook or folder beside it, favorite, rename, move to a folder, delete. */
export function TreeRowMenu({
  node,
  favorite,
  moveTargets,
  onNew,
  onToggleFavorite,
  onRename,
  onMove,
  onDelete,
}: {
  node: WorkspaceTreeNode;
  /** Whether the notebook is starred; ignored without `onToggleFavorite`. */
  favorite: boolean;
  moveTargets: MoveTarget[];
  onNew: (kind: WorkspaceEntryKind) => void;
  onToggleFavorite?: () => void;
  onRename: () => void;
  onMove: (folder: string) => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const isDir = node.kind === "dir";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-menu-trigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            tabIndex={-1}
            aria-label={t("tree.actionsFor", { name: node.name })}
            className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 data-popup-open:opacity-100"
          />
        }
      >
        <MoreHorizontal className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem data-testid="tree-menu-new-notebook" onClick={() => onNew("notebook")}>
          {t("tree.newNotebook")}
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="tree-menu-new-folder" onClick={() => onNew("folder")}>
          {t("tree.newFolder")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {!isDir && onToggleFavorite && (
          <DropdownMenuItem data-testid="tree-menu-favorite" onClick={onToggleFavorite}>
            {favorite ? t("tree.unfavorite") : t("tree.favorite")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem data-testid={isDir ? "tree-menu-rename" : "notebook-rename-trigger"} onClick={onRename}>
          {t("tree.renameAction")}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger data-testid="tree-menu-move">{t("tree.moveTo")}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-64 w-52">
            {moveTargets.map((f) => (
              <DropdownMenuItem key={f.path} disabled={f.disabled} onClick={() => onMove(f.path)} style={{ paddingLeft: 8 + f.depth * 14 }}>
                <Folder aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{f.name}</span>
              </DropdownMenuItem>
            ))}
            {moveTargets.every((f) => f.disabled) && <DropdownMenuItem disabled>{t("tree.noOtherFolder")}</DropdownMenuItem>}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="tree-menu-delete" variant="destructive" onClick={onDelete}>
          {t("tree.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
