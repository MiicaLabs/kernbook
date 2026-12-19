import type { ComponentType, ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Eraser,
  Link,
  Lock,
  LockOpen,
  MoreVertical,
  PanelRight,
  Scissors,
  Settings2,
  Trash2,
} from "lucide-react";
import { useI18n, type TranslationKey } from "../../i18n";
import { Button } from "../../primitives/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "../../primitives/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../../primitives/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../primitives/tooltip";

/** What the user can do to a cell. An action left undefined is not offered (a note has no output to clear). */
export interface CellActions {
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onCopyLink?: () => void;
  onCut?: () => void;
  onCopy?: () => void;
  onPasteBelow?: () => void;
  onDuplicate?: () => void;
  /** Code cells only: whether the cell is locked, and the toggle. */
  readonly?: boolean;
  onToggleReadonly?: () => void;
  mirrored?: boolean;
  onMirror?: () => void;
  onEditorSettings?: () => void;
  onClearOutput?: () => void;
  onDelete: () => void;
}

type Entry = { key: TranslationKey; icon: ComponentType<{ className?: string }>; run?: () => void; destructive?: boolean } | "separator";

function menuEntries(a: CellActions): Entry[] {
  return [
    { key: "cellActions.cut", icon: Scissors, run: a.onCut },
    { key: "cellActions.copy", icon: Copy, run: a.onCopy },
    { key: "cellActions.pasteBelow", icon: ClipboardPaste, run: a.onPasteBelow },
    { key: "cellActions.duplicate", icon: CopyPlus, run: a.onDuplicate },
    "separator",
    { key: "cellActions.copyLink", icon: Link, run: a.onCopyLink },
    ...(a.onToggleReadonly
      ? [{ key: a.readonly ? "cellActions.unlock" : "cellActions.lock", icon: a.readonly ? LockOpen : Lock, run: a.onToggleReadonly } as const]
      : []),
    ...(a.onMirror
      ? [{ key: a.mirrored ? "cellActions.unmirror" : "cellActions.mirror", icon: PanelRight, run: a.onMirror } as const]
      : []),
    ...(a.onEditorSettings ? [{ key: "cellActions.editorSettings", icon: Settings2, run: a.onEditorSettings } as const] : []),
    "separator",
    ...(a.onClearOutput ? [{ key: "cellActions.clearOutput", icon: Eraser, run: a.onClearOutput } as const] : []),
    { key: "cellActions.delete", icon: Trash2, run: a.onDelete, destructive: true },
  ];
}

/** The same entries for the ⋮ menu and the right-click menu. */
function MenuBody({ actions, Item, Separator }: {
  actions: CellActions;
  Item: typeof DropdownMenuItem | typeof ContextMenuItem;
  Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator;
}) {
  const { t } = useI18n();
  return menuEntries(actions).map((entry, i) =>
    entry === "separator" ? (
      <Separator key={i} />
    ) : (
      <Item
        key={entry.key}
        disabled={!entry.run}
        variant={entry.destructive ? "destructive" : "default"}
        className="whitespace-nowrap"
        onClick={() => entry.run?.()}
      >
        <entry.icon className="size-3.5" />
        {t(entry.key)}
      </Item>
    ),
  );
}

/** Opens the cell menu on right click. */
export function CellContextMenu({ actions, children }: { actions: CellActions; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div />}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-max min-w-56 rounded-2xl">
        <MenuBody actions={actions} Item={ContextMenuItem} Separator={ContextMenuSeparator} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function ToolButton({ label, onClick, children, pressed, danger, testId }: {
  label: string;
  testId?: string;
  onClick?: () => void;
  children: ReactNode;
  pressed?: boolean;
  danger?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            data-testid={testId}
            aria-label={label}
            aria-pressed={pressed}
            disabled={!onClick}
            onClick={(e) => {
              e.stopPropagation();
              onClick?.();
            }}
            className={`text-on-surface-muted hover:bg-surface-hover hover:text-on-surface aria-pressed:text-primary ${danger ? "hover:text-on-error-container" : ""}`}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The floating pill at the top right of a cell, shown on hover and focus: move, link, lock, pin, delete and ⋮.
 * It sits on the cell's top border, so showing it never shifts the layout.
 */
export function CellToolbar({ actions, pinControl, leading }: {
  actions: CellActions;
  pinControl?: ReactNode;
  /** Cell-specific controls shown first in the pill, such as a note's Split and Raw modes. */
  leading?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div
      data-testid="cell-toolbar"
      role="toolbar"
      aria-label={t("cellActions.toolbar")}
      className="cell-toolbar pointer-events-none absolute -top-3.5 right-4 z-10 flex translate-y-0.5 items-center gap-0.5 rounded-full border border-divider bg-surface-panel px-1 py-0.5 opacity-0 group-hover/cell:pointer-events-auto group-hover/cell:translate-y-0 group-hover/cell:opacity-100 group-focus-within/cell:pointer-events-auto group-focus-within/cell:translate-y-0 group-focus-within/cell:opacity-100"
    >
      {leading}
      <ToolButton label={t("cellActions.moveUp")} onClick={actions.onMoveUp}><ArrowUp /></ToolButton>
      <ToolButton label={t("cellActions.moveDown")} onClick={actions.onMoveDown}><ArrowDown /></ToolButton>
      <ToolButton label={t("cellActions.copyLink")} onClick={actions.onCopyLink}><Link /></ToolButton>
      {actions.onToggleReadonly && (
        <ToolButton
          label={actions.readonly ? t("cellActions.unlock") : t("cellActions.lock")}
          pressed={actions.readonly}
          onClick={actions.onToggleReadonly}
        >
          <Lock />
        </ToolButton>
      )}
      {pinControl}
      <ToolButton label={t("cellActions.delete")} onClick={actions.onDelete} danger><Trash2 /></ToolButton>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t("cellActions.more")}
              onClick={(e) => e.stopPropagation()}
              className="text-on-surface-muted hover:bg-surface-hover hover:text-on-surface"
            />
          }
        >
          <MoreVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max min-w-56 rounded-2xl">
          <MenuBody actions={actions} Item={DropdownMenuItem} Separator={DropdownMenuSeparator} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
