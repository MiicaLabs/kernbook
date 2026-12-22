import type { ReactNode } from "react";
import { Moon, PanelLeft, PanelRight, Search, Sun } from "lucide-react";
import { BrandMonogram } from "../components/BrandMonogram";
import { GitSyncTrigger } from "../components/git/GitSyncTrigger";
import { Segmented } from "../components/settings/kit";
import { useI18n } from "../i18n";
import { Button } from "../kit";
import { shortcutLabel } from "../lib/shortcuts";
import { Kbd } from "../primitives/kbd";
import type { UserPreferences } from "../ports";
import type { ActiveRoute } from "./notebook-helpers";

type Locale = UserPreferences["locale"];

/** The unified 44px macOS title bar: brand, sidebar toggle, search, page actions, Git, theme and Inspector toggle. */
export function TitleBar({
  view,
  sidebarOpen,
  sidebarWidth,
  focusView,
  isNotebook,
  folderOpen,
  dark,
  locale,
  gitVersion,
  notebookActions,
  onHome,
  onToggleSidebar,
  onOpenPalette,
  onChangeLocale,
  onOpenGit,
  onToggleTheme,
  onToggleInspector,
}: {
  view: ActiveRoute;
  sidebarOpen: boolean;
  sidebarWidth: number;
  focusView: boolean;
  isNotebook: boolean;
  folderOpen: boolean;
  dark: boolean;
  locale: Locale;
  gitVersion: number;
  notebookActions: ReactNode;
  onHome: () => void;
  onToggleSidebar: () => void;
  onOpenPalette: () => void;
  onChangeLocale: (locale: Locale) => void;
  onOpenGit: () => void;
  onToggleTheme: () => void;
  onToggleInspector: () => void;
}) {
  const { t } = useI18n();
  return (
    <header
      data-tauri-drag-region
      className="h-11 shrink-0 bg-surface-panel border-b border-divider pl-22 pr-4 flex items-center justify-between gap-3 select-none"
    >
      {/* The sidebar width minus the 88px left padding, so the toggle ends on the sidebar edge;
         with the sidebar hidden it sits next to the logo. */}
      <div
        className={`flex shrink-0 items-center ${sidebarOpen ? "justify-between" : "gap-3"}`}
        style={sidebarOpen ? { width: sidebarWidth - 88 } : undefined}
      >
        <Button variant="ghost" onClick={onHome} className="h-auto shrink-0 gap-1.5 p-0 hover:bg-transparent">
          <BrandMonogram size={20} />
          <span className="type-body-lg font-medium tracking-tight text-on-surface">Kernbook</span>
        </Button>

        {!focusView && (
          <div className="flex items-center gap-1">
            <Button variant="quiet" size="icon-toolbar" onClick={onToggleSidebar} aria-label={t("app.toggleSidebar")}>
              <PanelLeft className="w-4 h-4" />
            </Button>
          </div>
        )}
      </div>

      {/* The empty middle stays a drag region; below lg the search moves to the right-hand icons. */}
      <div data-tauri-drag-region className="flex min-w-0 flex-1 justify-center">
        {!focusView && (
          <Button
            variant="surface"
            size="toolbar"
            onClick={onOpenPalette}
            className="hidden w-full max-w-sm min-w-0 justify-between gap-2 bg-surface text-on-surface-muted hover:border-outline hover:bg-surface lg:flex dark:bg-surface dark:hover:bg-surface"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t("app.searchPlaceholder")}</span>
            </span>
            <Kbd>{shortcutLabel("palette")}</Kbd>
          </Button>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {!focusView && (
          <Button
            variant="quiet"
            size="icon-toolbar"
            onClick={onOpenPalette}
            aria-label={t("app.searchLabel")}
            className="lg:hidden"
          >
            <Search className="w-4 h-4" />
          </Button>
        )}
        {isNotebook && notebookActions}

        {view === "onboarding" && (
          <Segmented
            label={t("onboarding.language")}
            value={locale}
            options={[
              { value: "en", label: "EN" },
              { value: "fr", label: "FR" },
            ]}
            onChange={onChangeLocale}
          />
        )}
        {folderOpen && view !== "onboarding" && (
          <GitSyncTrigger onOpen={onOpenGit} active={view === "git"} refreshKey={gitVersion} />
        )}

        <Button variant="quiet" size="icon-toolbar" onClick={onToggleTheme} aria-label={t("app.toggleTheme")}>
          {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </Button>

        {isNotebook && (
          <Button variant="quiet" size="icon-toolbar" onClick={onToggleInspector} aria-label={t("app.toggleInspector")}>
            <PanelRight className="w-4 h-4" />
          </Button>
        )}
      </div>
    </header>
  );
}
