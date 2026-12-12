import {
  Contrast,
  Cpu,
  FilePlus2,
  KeyRound,
  PackagePlus,
  Play,
  RotateCcw,
  Save,
  Share,
  ShieldCheck,
  Square,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "../primitives/command";
import type { ActiveRoute } from "../KernbookApp";

export function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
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
      <CommandInput placeholder="Type a command or search notebooks..." />
      <CommandList>
        <CommandEmpty>No matching commands or notebooks.</CommandEmpty>

        <CommandGroup heading="Execution">
          <CommandItem onSelect={() => runAndClose(onRunAll)}>
            <Play className="w-4 h-4 mr-2" />
            <span>Run All Cells</span>
            <CommandShortcut>⌘⇧↵</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(() => onNavigate("runtimes"))}>
            <RotateCcw className="w-4 h-4 mr-2" />
            <span>Restart Active Kernel</span>
            <CommandShortcut>⌘⇧R</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(onInterrupt)}>
            <Square className="w-4 h-4 mr-2" />
            <span>Interrupt Execution</span>
            <CommandShortcut>⌘.</CommandShortcut>
          </CommandItem>
        </CommandGroup>

        <CommandGroup heading="Workspace & Rust">
          <CommandItem onSelect={() => runAndClose(onNewNotebook)}>
            <FilePlus2 className="w-4 h-4 mr-2" />
            <span>New Notebook</span>
            <CommandShortcut>⌘N</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(onSave)}>
            <Save className="w-4 h-4 mr-2" />
            <span>Save Notebook</span>
            <CommandShortcut>⌘S</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(onSaveAs)}>
            <Save className="w-4 h-4 mr-2" />
            <span>Save Notebook As…</span>
            <CommandShortcut>⌘⇧S</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(() => onNavigate("notebook"))}>
            <PackagePlus className="w-4 h-4 mr-2" />
            <span>Add Rust Crate Dependency</span>
            <CommandShortcut>⌘⇧D</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(() => onNavigate("notebook"))}>
            <Share className="w-4 h-4 mr-2" />
            <span>Export Notebook to Cargo Project</span>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(onToggleTheme)}>
            <Contrast className="w-4 h-4 mr-2" />
            <span>Switch Theme: Light / Dark</span>
            <CommandShortcut>⌘⇧L</CommandShortcut>
          </CommandItem>
        </CommandGroup>

        <CommandGroup heading="Navigation">
          <CommandItem onSelect={() => runAndClose(() => onNavigate("runtimes"))}>
            <Cpu className="w-4 h-4 mr-2" />
            <span>Open Runtimes Manager</span>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(() => onNavigate("secrets"))}>
            <KeyRound className="w-4 h-4 mr-2" />
            <span>Open Secrets (Keychain)</span>
          </CommandItem>
          <CommandItem onSelect={() => runAndClose(() => onNavigate("doctor"))}>
            <ShieldCheck className="w-4 h-4 mr-2" />
            <span>Run Environment Doctor</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
