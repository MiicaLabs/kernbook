import { createContext, useContext, type KeyboardEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { TranslationKey } from "../../i18n";
import { useI18n } from "../../i18n";
import type { UserPreferences } from "../../ports";
import { ToggleGroup, ToggleGroupItem } from "../../primitives/toggle-group";
import { cn } from "../../lib/utils";

export const SECTION_IDS = ["general", "editor", "shortcuts", "workspace", "git", "security", "about"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** One searchable setting: a title, an optional subtitle and the control. */
export interface SettingsItem {
  id: string;
  title: TranslationKey;
  description?: TranslationKey;
  /** More dictionary keys the search should match, such as option names. */
  keywords?: TranslationKey[];
  /** Literal text the search should match, such as key names. */
  rawKeywords?: string[];
  /** `row` puts the control beside the text; `stack` puts it below. */
  layout?: "row" | "stack";
  control: ReactNode;
}

export interface SettingsSection {
  id: SectionId;
  label: TranslationKey;
  icon: LucideIcon;
  items: SettingsItem[];
}

/** What every control needs from the Settings view. */
export interface SettingsContextValue {
  prefs: UserPreferences;
  onUpdate: (patch: Partial<UserPreferences>) => void;
  trusted: boolean;
  onToggleTrust: (trusted: boolean) => void;
  defaultFolder: string;
  onChooseFolder: () => void;
  /** Absolute path of the open workspace folder, or null for a standalone notebook. */
  workspacePath: string | null;
  onOpenSecrets?: () => void;
  /** Shows the first-launch onboarding again; the replay button shows only when given. */
  onReplayOnboarding?: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);
export const SettingsProvider = SettingsContext.Provider;

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("useSettings must be used inside SettingsView");
  return value;
}

/** Title and muted subtitle of a setting; the control sits beside them or below. */
export function SettingBlock({
  item,
  children,
}: {
  item: Pick<SettingsItem, "id" | "title" | "description" | "layout">;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const row = item.layout === "row";
  return (
    <div data-testid={`setting-${item.id}`} className={cn("flex gap-4 py-4", row ? "items-center justify-between" : "flex-col")}>
      <div className="min-w-0">
        <h3 className="text-[14px] font-medium text-on-surface">{t(item.title)}</h3>
        {item.description && <p className="mt-1 max-w-[60ch] text-[13px] leading-snug text-on-surface-muted">{t(item.description)}</p>}
      </div>
      <div className={cn("min-w-0", row && "shrink-0")}>{children}</div>
    </div>
  );
}

/** A single-choice segmented control. Pressing the chosen option again keeps it chosen. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; testId?: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  testId?: string;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      data-testid={testId}
      spacing={0.5}
      value={[String(value)]}
      className="flex-wrap rounded-full border border-divider bg-surface-inset p-0.5"
      onValueChange={([next]) => {
        const chosen = options.find((o) => String(o.value) === next);
        if (chosen) onChange(chosen.value);
      }}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={String(option.value)}
          value={String(option.value)}
          data-testid={option.testId}
          className={SEGMENT_ITEM}
        >
          {option.icon}
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** One option of a pill of choices: shared by `Segmented`, the theme mode switch and multi-select pills. */
export const SEGMENT_ITEM =
  "h-7 gap-1.5 rounded-full px-3.5 text-[12px] text-on-surface-variant hover:bg-transparent hover:text-on-surface aria-pressed:bg-surface-card aria-pressed:font-semibold aria-pressed:text-on-surface aria-pressed:shadow-xs aria-pressed:ring-1 aria-pressed:ring-outline";

/** The outline pill button every settings action uses. */
export const PILL_BUTTON = "h-8 w-fit shrink-0 rounded-full border-divider bg-surface-inset px-3.5 text-[12px] hover:bg-surface-hover";

/** A rounded inset line for a list entry inside a setting: a path, a cache, an account. */
export function InsetRow({ icon, children, action, testId }: { icon?: ReactNode; children: ReactNode; action?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex min-h-12 items-center gap-3 rounded-xl border border-divider bg-surface-inset px-3.5 py-2.5">
      {icon && (
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-divider bg-surface-card text-on-surface-variant [&_svg]:size-4">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

/** A small green or grey dot that says whether something is set up. */
export function StatusDot({ ok }: { ok: boolean }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", ok ? "bg-emerald" : "bg-on-surface-muted/50")} />;
}

/** A labelled field of a form inside a setting. */
export function Field({ label, children, as: Tag = "label" }: { label: string; children: ReactNode; as?: "label" | "div" }) {
  return (
    <Tag className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-on-surface">{label}</span>
      {children}
    </Tag>
  );
}

const RADIO_STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Arrow keys move the choice inside a `radiogroup` of buttons, which keeps a single tab stop on the checked one. */
export function onRadioGroupKeyDown(e: KeyboardEvent<HTMLElement>) {
  const step = RADIO_STEP[e.key];
  if (!step) return;
  const radios = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
  const index = radios.indexOf(document.activeElement as HTMLElement);
  if (index < 0) return;
  e.preventDefault();
  const next = radios[(index + step + radios.length) % radios.length];
  next.focus();
  next.click();
}
