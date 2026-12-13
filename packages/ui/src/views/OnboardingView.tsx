import { FolderOpen, FolderPlus } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { BrandMonogram } from "../components/BrandMonogram";
import type { LanguageId, LanguageState, LanguageStatus } from "../lib/language-status";
import { cn } from "../lib/utils";
import { Button } from "../primitives/button";
import { Kbd } from "../primitives/kbd";
import { Switch } from "../primitives/switch";

export type WorkspaceChoice = "starter" | "open";

const LABEL: Record<LanguageState, string> = {
  ready: "Ready",
  missing: "Not detected",
  checking: "Checking…",
  configuring: "Configuring…",
};
const DOT: Record<LanguageState, string> = {
  ready: "bg-emerald",
  missing: "bg-on-surface-muted",
  checking: "bg-on-surface-muted",
  configuring: "bg-primary",
};

export function OnboardingView({
  statuses,
  notice,
  onOpenDoctor,
  onCheck,
  onSetUp,
  onContinue,
  paletteShortcut,
}: {
  statuses: LanguageStatus[];
  /** Why the last setup did not finish; `detail` is the last line of its log. */
  notice?: { message: string; detail?: string } | null;
  onOpenDoctor: () => void;
  onCheck: () => void;
  onSetUp: (id: LanguageId) => void;
  onContinue: (choice: WorkspaceChoice, trust: boolean) => void;
  paletteShortcut: string;
}) {
  const [choice, setChoice] = useState<WorkspaceChoice>("starter");
  const [trust, setTrust] = useState(true);

  return (
    <div className="h-full overflow-y-auto px-6">
      <div className="min-h-full flex items-center justify-center py-8">
        <div className="relative w-full max-w-[780px] flex flex-col gap-6">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-0 size-[560px] -translate-x-1/2 -translate-y-1/4"
            style={{
              background:
                "radial-gradient(closest-side, color-mix(in srgb, var(--qs-primary) 16%, transparent), transparent)",
            }}
          />

          <div className="relative flex flex-col items-center gap-3 text-center">
            <BrandMonogram size={52} />
            <h1 className="text-[30px] leading-9 font-semibold tracking-[-0.5px] text-on-surface">
              Welcome to kernbook
            </h1>
            <p className="text-[14px] text-on-surface-variant">
              A calm, local-first polyglot notebook studio in plain Markdown.
            </p>
          </div>

          <section aria-label="Languages" className="relative flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-divider bg-surface-card px-3 py-1.5">
              <span className="rounded-md border border-divider bg-surface-inset px-1.5 py-0.5 font-mono text-[11px] font-semibold text-on-surface-variant">
                v1
              </span>
              <ul className="flex flex-wrap items-center gap-x-4">
                {statuses.map(({ id, name, state }) => (
                  <li key={id} className="relative flex items-center gap-1.5 py-3">
                    <span className="text-[13px] font-medium text-on-surface">{name}</span>
                    <span className="inline-flex h-[22px] items-center gap-1.5 rounded-full bg-surface-inset px-2.5 text-xs font-medium text-on-surface-variant transition-colors duration-120 ease-out">
                      <span className={cn("size-1.5 rounded-full", DOT[state])} />
                      {LABEL[state]}
                    </span>
                    {state === "missing" && id !== "notes" && id !== "sql" && (
                      <Button
                        variant="link"
                        onClick={() => onSetUp(id)}
                        className="h-auto p-0 text-xs font-medium"
                      >
                        Set up
                      </Button>
                    )}
                    {state === "configuring" && (
                      <span
                        aria-hidden
                        className="absolute inset-x-0 bottom-1.5 h-0.5 overflow-hidden rounded-full bg-divider"
                      >
                        <span className="setup-progress-bar absolute inset-y-0 w-1/3 rounded-full bg-primary" />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <Button
                variant="outline"
                size="sm"
                onClick={onCheck}
                className="ml-auto border-divider bg-surface-panel px-2 text-on-surface hover:border-outline hover:bg-surface-panel"
              >
                Check Environment
              </Button>
            </div>
            {notice && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-divider bg-error-container/30 px-3 py-2 text-xs text-on-error-container"
              >
                <span className="font-medium">{notice.message}</span>
                {notice.detail && <code className="font-mono text-on-surface-variant">{notice.detail}</code>}
                <Button variant="link" onClick={onOpenDoctor} className="ml-auto h-auto p-0 text-xs font-medium">
                  Open Doctor
                </Button>
              </div>
            )}
            <p className="px-1 text-xs text-on-surface-muted">
              A starting set for v1, not a boundary. Work with whichever languages your machine has.
            </p>
          </section>

          <section aria-label="Starting workspace" className="relative flex flex-col gap-2">
            <h2 className="px-1 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
              Starting workspace
            </h2>
            <div role="radiogroup" aria-label="Starting workspace" className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <ChoiceCard
                selected={choice === "starter"}
                onSelect={() => setChoice("starter")}
                icon={<FolderPlus className="size-[18px]" />}
                title="Create Starter Workspace"
                description="A ready-to-run folder with a welcome notebook."
              >
                <PathChip path="~/Documents/Kernbook" trailing="welcome.md" />
                <label className="flex items-center gap-2 text-xs font-medium text-on-surface">
                  <Switch size="sm" checked={trust} onCheckedChange={setTrust} aria-label="Trust this new folder" />
                  Trust this new folder
                </label>
              </ChoiceCard>
              <ChoiceCard
                selected={choice === "open"}
                onSelect={() => setChoice("open")}
                icon={<FolderOpen className="size-[18px]" />}
                title="Open Existing Folder"
                description="Pick a folder you already work in."
              >
                <PathChip path="Choose a folder…" muted />
                <div className="flex flex-col items-start gap-1.5">
                  <span className="inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-container px-2.5 text-xs font-medium text-on-amber-container">
                    <span className="size-1.5 rounded-full bg-amber" />
                    Restricted Mode
                  </span>
                  <p className="text-[11px] text-on-surface-muted">Code cells stay locked until you trust it.</p>
                </div>
              </ChoiceCard>
            </div>
          </section>

          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-xs text-on-surface-muted">
              Reopen this view anytime with <Kbd>{paletteShortcut}</Kbd>
            </p>
            <div className="flex items-center gap-3">
              <span className="text-xs text-on-surface-muted">Ready with whichever languages you have.</span>
              <Button size="lg" onClick={() => onContinue(choice, trust)} className="px-5">
                Continue
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ChoiceCard({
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
  children: ReactNode;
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
        "flex cursor-pointer flex-col gap-3 rounded-[14px] border bg-surface-card p-4 outline-none transition-[border-color,box-shadow,transform] duration-120 ease-out focus-visible:ring-3 focus-visible:ring-ring/50",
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

function PathChip({ path, trailing, muted }: { path: string; trailing?: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-divider bg-surface-inset px-2.5 py-1.5 font-mono text-xs">
      <span className={cn("truncate", muted ? "text-on-surface-muted" : "text-on-surface")}>{path}</span>
      {trailing && <span className="shrink-0 text-on-surface-muted">{trailing}</span>}
    </div>
  );
}
