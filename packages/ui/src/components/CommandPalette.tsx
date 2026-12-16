import {
  Contrast,
  Cpu,
  FilePlus2,
  FileText,
  KeyRound,
  PackagePlus,
  Play,
  RotateCcw,
  Save,
  Settings,
  Share,
  ShieldCheck,
  Sparkles,
  Square,
} from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "../primitives/command";
import { useI18n } from "../i18n";
import type { ActiveRoute } from "../KernbookApp";
import { shortcutLabel } from "../lib/shortcuts";
import type { WorkspaceFile } from "../ports";

export function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
  files,
  onOpenFile,
  onNewNotebook,
  onSave,
  onSaveAs,
  onToggleTheme,
  onRunAll,
  onInterrupt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (route: ActiveRoute) => void;
  files: WorkspaceFile[];
  onOpenFile: (path: string) => void;
  onNewNotebook: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onToggleTheme: () => void;
  onRunAll: () => void;
  onInterrupt: () => void;
}) {
  const { t } = useI18n();
  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <Command>
        <CommandInput placeholder={t("palette.placeholder")} />
        <CommandList>
          <CommandEmpty>{t("palette.empty")}</CommandEmpty>

          <CommandGroup heading={t("palette.group.execution")}>
            <CommandItem onSelect={() => runAndClose(onRunAll)}>
              <Play className="w-4 h-4 mr-2" />
              <span>{t("palette.runAll")}</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("runtimes"))}>
              <RotateCcw className="w-4 h-4 mr-2" />
              <span>{t("palette.restartKernel")}</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onInterrupt)}>
              <Square className="w-4 h-4 mr-2" />
              <span>{t("palette.interrupt")}</span>
              <CommandShortcut>{shortcutLabel("interrupt")}</CommandShortcut>
            </CommandItem>
          </CommandGroup>

          <CommandGroup heading={t("palette.group.workspace")}>
            <CommandItem onSelect={() => runAndClose(onNewNotebook)}>
              <FilePlus2 className="w-4 h-4 mr-2" />
              <span>{t("palette.newNotebook")}</span>
              <CommandShortcut>{shortcutLabel("newNotebook")}</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onSave)}>
              <Save className="w-4 h-4 mr-2" />
              <span>{t("palette.save")}</span>
              <CommandShortcut>{shortcutLabel("save")}</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onSaveAs)}>
              <Save className="w-4 h-4 mr-2" />
              <span>{t("palette.saveAs")}</span>
              <CommandShortcut>{shortcutLabel("saveAs")}</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("notebook"))}>
              <PackagePlus className="w-4 h-4 mr-2" />
              <span>{t("palette.addCrate")}</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("notebook"))}>
              <Share className="w-4 h-4 mr-2" />
              <span>{t("palette.exportCargo")}</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onToggleTheme)}>
              <Contrast className="w-4 h-4 mr-2" />
              <span>{t("palette.theme")}</span>
              <CommandShortcut>{shortcutLabel("theme")}</CommandShortcut>
            </CommandItem>
          </CommandGroup>

          <CommandGroup heading={t("palette.group.notebooks")}>
            {files.map((file) => (
              <CommandItem
                key={file.path}
                value={file.path}
                onSelect={() => runAndClose(() => onOpenFile(file.path))}
              >
                <FileText className="w-4 h-4 mr-2" />
                <span>{file.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>

          <CommandGroup heading={t("palette.group.navigation")}>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("runtimes"))}>
              <Cpu className="w-4 h-4 mr-2" />
              <span>{t("palette.runtimes")}</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("secrets"))}>
              <KeyRound className="w-4 h-4 mr-2" />
              <span>{t("palette.secrets")}</span>
              <CommandShortcut>{shortcutLabel("secrets")}</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("doctor"))}>
              <ShieldCheck className="w-4 h-4 mr-2" />
              <span>{t("palette.doctor")}</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("onboarding"))}>
              <Sparkles className="w-4 h-4 mr-2" />
              <span>{t("palette.welcome")}</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("settings"))}>
              <Settings className="w-4 h-4 mr-2" />
              <span>{t("palette.settings")}</span>
              <CommandShortcut>{shortcutLabel("settings")}</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
