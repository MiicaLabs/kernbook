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
  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <Command>
        <CommandInput placeholder="Type a command or search notebooks..." />
        <CommandList>
          <CommandEmpty>No matching commands or notebooks.</CommandEmpty>

          <CommandGroup heading="Execution">
            <CommandItem onSelect={() => runAndClose(onRunAll)}>
              <Play className="w-4 h-4 mr-2" />
              <span>Run All Cells</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("runtimes"))}>
              <RotateCcw className="w-4 h-4 mr-2" />
              <span>Restart Active Kernel</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onInterrupt)}>
              <Square className="w-4 h-4 mr-2" />
              <span>Interrupt Execution</span>
              <CommandShortcut>{shortcutLabel("interrupt")}</CommandShortcut>
            </CommandItem>
          </CommandGroup>

          <CommandGroup heading="Workspace">
            <CommandItem onSelect={() => runAndClose(onNewNotebook)}>
              <FilePlus2 className="w-4 h-4 mr-2" />
              <span>New Notebook</span>
              <CommandShortcut>{shortcutLabel("newNotebook")}</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onSave)}>
              <Save className="w-4 h-4 mr-2" />
              <span>Save Notebook</span>
              <CommandShortcut>{shortcutLabel("save")}</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onSaveAs)}>
              <Save className="w-4 h-4 mr-2" />
              <span>Save Notebook As…</span>
              <CommandShortcut>{shortcutLabel("saveAs")}</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("notebook"))}>
              <PackagePlus className="w-4 h-4 mr-2" />
              <span>Add Rust Crate Dependency</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("notebook"))}>
              <Share className="w-4 h-4 mr-2" />
              <span>Export Notebook to Cargo Project</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onToggleTheme)}>
              <Contrast className="w-4 h-4 mr-2" />
              <span>Switch Theme: Light / Dark</span>
              <CommandShortcut>{shortcutLabel("theme")}</CommandShortcut>
            </CommandItem>
          </CommandGroup>

          <CommandGroup heading="Notebooks">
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

          <CommandGroup heading="Navigation">
            <CommandItem onSelect={() => runAndClose(() => onNavigate("runtimes"))}>
              <Cpu className="w-4 h-4 mr-2" />
              <span>Open Runtimes Manager</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("secrets"))}>
              <KeyRound className="w-4 h-4 mr-2" />
              <span>Open Secrets (Keychain)</span>
              <CommandShortcut>{shortcutLabel("secrets")}</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("doctor"))}>
              <ShieldCheck className="w-4 h-4 mr-2" />
              <span>Run Environment Doctor</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("onboarding"))}>
              <Sparkles className="w-4 h-4 mr-2" />
              <span>Show Welcome Setup</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(() => onNavigate("settings"))}>
              <Settings className="w-4 h-4 mr-2" />
              <span>Open Settings</span>
              <CommandShortcut>{shortcutLabel("settings")}</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
