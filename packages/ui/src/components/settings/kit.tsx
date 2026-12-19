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
  options: { value: T; label: string; testId?: string }[];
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
          className="h-6 rounded-full px-3 text-[11px] text-on-surface-variant hover:bg-transparent hover:text-on-surface aria-pressed:bg-surface-card aria-pressed:font-semibold aria-pressed:text-on-surface aria-pressed:shadow-xs"
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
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
