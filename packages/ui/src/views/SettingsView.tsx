import { Search, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { aboutSection } from "../components/settings/about";
import { editorSection } from "../components/settings/editor";
import { generalSection } from "../components/settings/general";
import { gitSection } from "../components/settings/git";
import {
  SettingBlock,
  SettingsProvider,
  type SectionId,
  type SettingsContextValue,
  type SettingsItem,
  type SettingsSection,
} from "../components/settings/kit";
import { securitySection } from "../components/settings/security";
import { shortcutsSection } from "../components/settings/shortcuts";
import { workspaceSection } from "../components/settings/workspace";
import { useI18n, type Translate } from "../i18n";
import { cn } from "../lib/utils";
import type { AppPreferences, UserPreferences } from "../ports";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "../primitives/input-group";

// AppPreferences stays exported for the host's legacy preferences document.
export type { AppPreferences, UserPreferences };

const SECTIONS: SettingsSection[] = [generalSection, editorSection, shortcutsSection, workspaceSection, gitSection, securitySection, aboutSection];

const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Everything a setting can be found by: its title, subtitle, option names and the name of its section. */
const searchText = (t: Translate, section: SettingsSection, item: SettingsItem) =>
  fold(
    [t(section.label), t(item.title), item.description && t(item.description), ...(item.keywords ?? []).map((k) => t(k)), ...(item.rawKeywords ?? [])]
      .filter(Boolean)
      .join(" "),
  );

export interface SettingsViewProps {
  prefs: UserPreferences;
  /** Applies a change; the host saves the whole document and applies it to the page. */
  onUpdate: (patch: Partial<UserPreferences>) => void;
  trusted: boolean;
  onToggleTrust: (trusted: boolean) => void;
  defaultFolder: string;
  onChooseFolder: () => void;
  /** Absolute path of the open workspace folder, for the manifest editor and the trust section. */
  workspacePath?: string | null;
  /** Opens the Secrets view; the shortcut to it shows only when given. */
  onOpenSecrets?: () => void;
  /** Shows the first-launch onboarding again, from About. */
  onReplayOnboarding?: () => void;
  /** The section shown when the view opens. */
  initialSection?: SectionId;
}

function ItemList({ items }: { items: SettingsItem[] }) {
  return (
    <div className="flex flex-col divide-y divide-divider">
      {items.map((item) => (
        <SettingBlock key={item.id} item={item}>
          {item.control}
        </SettingBlock>
      ))}
    </div>
  );
}

const CARD = "rounded-card border border-divider bg-surface-card px-6 py-2 cell-elevation";

export function SettingsView({
  prefs,
  onUpdate,
  trusted,
  onToggleTrust,
  defaultFolder,
  onChooseFolder,
  workspacePath = null,
  onOpenSecrets,
  onReplayOnboarding,
  initialSection = "general",
}: SettingsViewProps) {
  const { t } = useI18n();
  const [active, setActive] = useState<SectionId>(initialSection);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const context = useMemo<SettingsContextValue>(
    () => ({ prefs, onUpdate, trusted, onToggleTrust, defaultFolder, onChooseFolder, workspacePath, onOpenSecrets, onReplayOnboarding }),
    [prefs, onUpdate, trusted, onToggleTrust, defaultFolder, onChooseFolder, workspacePath, onOpenSecrets, onReplayOnboarding],
  );

  const needle = fold(query.trim());
  const results = useMemo(
    () =>
      needle === ""
        ? []
        : SECTIONS.map((section) => ({
            section,
            items: section.items.filter((item) => searchText(t, section, item).includes(needle)),
          })).filter((group) => group.items.length > 0),
    [needle, t],
  );
  const current = SECTIONS.find((s) => s.id === active) ?? SECTIONS[0];

  return (
    <SettingsProvider value={context}>
      <div className="mx-auto flex items-start gap-6" style={{ maxWidth: 980 }}>
        <div className="flex w-[210px] shrink-0 flex-col gap-3 pt-1">
          <InputGroup className="bg-surface-inset">
            <InputGroupAddon>
              <Search aria-hidden className="size-3.5 text-on-surface-muted" />
            </InputGroupAddon>
            <InputGroupInput
              ref={searchRef}
              type="search"
              data-testid="settings-search"
              aria-label={t("settings.search")}
              placeholder={t("settings.searchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  setQuery("");
                }
              }}
              // The explicit clear button replaces WebKit's own, which has no label and ignores the theme.
              className="text-[13px] placeholder:text-on-surface-muted [&::-webkit-search-cancel-button]:appearance-none"
            />
            {query && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  data-testid="settings-search-clear"
                  aria-label={t("settings.clearSearch")}
                  onClick={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                  className="text-on-surface-muted hover:text-on-surface"
                >
                  <X aria-hidden />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <nav aria-label={t("settings.categories")} className="flex flex-col gap-1">
            {SECTIONS.map((section) => {
              const Icon = section.icon;
              const selected = needle === "" && active === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  data-testid={`settings-nav-${section.id}`}
                  aria-current={selected ? "page" : undefined}
                  onClick={() => {
                    setQuery("");
                    setActive(section.id);
                  }}
                  className={cn(
                    "flex min-h-9 items-center gap-2.5 rounded-full px-3.5 py-1.5 text-left text-[13px] leading-snug font-medium transition-colors",
                    selected ? "bg-primary-container text-on-primary-container" : "text-on-surface-variant hover:bg-surface-hover hover:text-on-surface",
                  )}
                >
                  <Icon aria-hidden className="size-3.5 shrink-0" />
                  {/* Long French labels wrap instead of being cut. */}
                  <span className="min-w-0">{t(section.label)}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="min-w-0 flex-1" data-testid="settings-content">
          {needle === "" ? (
            <section aria-labelledby={`settings-${current.id}-title`} data-testid={`settings-section-${current.id}`} className="flex flex-col gap-4">
              <header className="flex items-center gap-3 px-1">
                <span aria-hidden className="flex size-10 items-center justify-center rounded-2xl border border-divider bg-surface-card text-primary">
                  <current.icon className="size-5" />
                </span>
                <h2 id={`settings-${current.id}-title`} className="text-[29px] leading-tight font-semibold tracking-[-0.02em] text-on-surface">
                  {t(current.label)}
                </h2>
              </header>
              <div className={CARD}>
                <ItemList items={current.items} />
              </div>
            </section>
          ) : results.length === 0 ? (
            <p role="status" data-testid="settings-empty" className="px-1 py-6 text-[13px] text-on-surface-muted">
              {t("settings.noResults", { query: query.trim() })}
            </p>
          ) : (
            <div className="flex flex-col gap-3" data-testid="settings-results">
              {results.map(({ section, items }) => (
                <section key={section.id} aria-labelledby={`settings-result-${section.id}`} data-testid={`settings-result-${section.id}`} className={CARD}>
                  <h2 id={`settings-result-${section.id}`} className="pt-3 text-[16px] font-semibold text-on-surface">
                    {t(section.label)}
                  </h2>
                  <ItemList items={items} />
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </SettingsProvider>
  );
}
