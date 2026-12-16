import { FileInput, FolderOpen, Plus } from "lucide-react";
import { useI18n } from "../../i18n";
import { shortcutLabel } from "../../lib/shortcuts";
import { Button } from "../../primitives/button";
import { Kbd } from "../../primitives/kbd";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../primitives/tooltip";

const ICON_BUTTON = "size-8 shrink-0 rounded-[6px] border-divider text-on-surface";

/** One icon-only button with an accessible name and a tooltip that opens without delay. */
function IconAction({
  testId,
  label,
  shortcut,
  onClick,
  children,
}: {
  testId: string;
  label: string;
  shortcut?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button data-testid={testId} variant="outline" size="icon" aria-label={label} onClick={onClick} className={ICON_BUTTON} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The single top row of the sidebar: "New notebook" fills the width, and two square icon buttons open a
 * folder or a file. New folders are created from the file tree's context menu.
 */
export function SidebarHeader({
  workspaceName,
  onNewNotebook,
  onOpenFolder,
  onOpenFile,
}: {
  /** Name of the open folder, shown in the tooltip of the new notebook button; absent for standalone notebooks. */
  workspaceName?: string;
  onNewNotebook: () => void;
  onOpenFolder: () => void;
  onOpenFile: () => void;
}) {
  const { t } = useI18n();
  const newLabel = `${t("sidebar.newNotebook")} (${shortcutLabel("newNotebook")})`;
  return (
    <TooltipProvider delay={0}>
      <div data-testid="sidebar-header" className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          data-testid="sidebar-new-notebook"
          onClick={onNewNotebook}
          aria-label={newLabel}
          title={workspaceName ? t("sidebar.newNotebookIn", { shortcut: shortcutLabel("newNotebook"), workspace: workspaceName }) : newLabel}
          className="h-8 min-w-0 flex-1 justify-start gap-1.5 rounded-[6px] border-divider px-2.5 text-[12px] text-on-surface"
        >
          <Plus aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{t("sidebar.newNotebook")}</span>
        </Button>
        <IconAction testId="sidebar-open-folder" label={t("sidebar.openFolder")} onClick={onOpenFolder}>
          <FolderOpen aria-hidden className="size-3.5" />
        </IconAction>
        <IconAction
          testId="sidebar-open-notebook"
          label={t("sidebar.openFile")}
          shortcut={shortcutLabel("openNotebook")}
          onClick={onOpenFile}
        >
          <FileInput aria-hidden className="size-3.5" />
        </IconAction>
      </div>
    </TooltipProvider>
  );
}
