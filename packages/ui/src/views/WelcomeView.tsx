import { ChevronRight, Star, FilePlus2, FileText, FolderOpen, FileUp, TriangleAlert, X } from "lucide-react";
import { Badge, Button, SectionTitle, EmptyState } from "../kit";
import type { CSSProperties, ReactNode } from "react";
import { BrandMonogram } from "../components/BrandMonogram";
import { LanguageGlyph } from "../components/LanguageGlyph";
import { LANGUAGE_META, type CellLanguage } from "../components/CodeCell";
import { useI18n, type Translate } from "../i18n";
import { Kbd } from "../primitives/kbd";
import type { RecentWorkspace } from "../ports";

const AGO_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** "2 hours ago", "yesterday"; `unixSeconds` is a Unix time. */
function ago(unixSeconds: number, locale: string, t: Translate): string {
  const diff = unixSeconds - Date.now() / 1000;
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, seconds] of AGO_UNITS) {
    if (Math.abs(diff) >= seconds) return format.format(Math.round(diff / seconds), unit);
  }
  return t("time.justNow");
}

/** The languages a notebook runs locally. */
const RUNTIMES = Object.entries(LANGUAGE_META).map(([language, { label }]) => ({ language: language as CellLanguage, label }));

/** Staggers the entrance of one block of the page. */
const reveal = (step: number) => ({ className: "welcome-reveal", style: { "--reveal-step": step } as CSSProperties });

/** Home: shown when no notebook is open. */
export function WelcomeView({
  workspaces,
  onOpenWorkspace,
  onRemoveWorkspace,
  onOpenFolder,
  onNewNotebook,
  onOpenNotebook,
  onOpenStarter,
  starterExists,
  needsAttention,
  onOpenDoctor,
  shortcuts,
  favorites = [],
  onOpenFavorite,
}: {
  workspaces: RecentWorkspace[];
  onOpenWorkspace: (path: string) => void;
  onRemoveWorkspace: (path: string) => void;
  onOpenFolder: () => void;
  onNewNotebook: () => void;
  onOpenNotebook: () => void;
  onOpenStarter: () => void;
  /** `welcome.md` is already in the default folder; undefined until the host has answered. */
  starterExists?: boolean;
  /** Doctor reported a failing check. */
  needsAttention: boolean;
  onOpenDoctor: () => void;
  shortcuts: { palette: string; newNotebook: string; openNotebook: string };
  /** Starred notebooks (absolute paths), pinned above the recent workspaces. */
  favorites?: string[];
  onOpenFavorite?: (path: string) => void;
}) {
  const { t, locale } = useI18n();
  return (
    <div className="relative isolate h-full overflow-y-auto px-6">
      <div aria-hidden className="welcome-glow pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px]" />
      <div className="mx-auto flex min-h-full w-full max-w-[920px] flex-col justify-center gap-8 py-10">
        <header className="flex flex-col gap-2">
          <span {...reveal(0)}>
            <BrandMonogram size={32} />
          </span>
          <h1 {...reveal(1)} className="welcome-reveal mt-2 type-display text-on-surface">
            {t("welcome.title")}
          </h1>
          <p {...reveal(2)} className="welcome-reveal type-lead text-on-surface-variant">{t("welcome.subtitle")}</p>
          <ul {...reveal(3)} aria-label={t("welcome.runtimes")} className="welcome-reveal mt-2 flex flex-wrap gap-2">
            {RUNTIMES.map((runtime) => (
              <li
                key={runtime.language}
                className="flex items-center gap-2 rounded-full border border-divider bg-surface-panel py-1 pr-3 pl-2 type-body text-on-surface-variant"
              >
                <LanguageGlyph language={runtime.language} size={16} />
                {runtime.label}
              </li>
            ))}
          </ul>
        </header>

        <div {...reveal(4)} className="welcome-reveal grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-10">
          <div className="flex min-w-0 flex-col gap-6">
          {favorites.length > 0 && onOpenFavorite && (
            <section aria-label={t("sidebar.favorites")} className="flex flex-col gap-2">
              <h2 className="px-1 type-overline text-on-surface-muted">{t("sidebar.favorites")}</h2>
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {favorites.map((path) => {
                  const name = path.split("/").filter(Boolean).pop() ?? path;
                  return (
                    <li key={path}>
                      <Button
                        variant="ghost"
                        title={path}
                        onClick={() => onOpenFavorite(path)}
                        className="h-auto w-full justify-start gap-3 rounded-card border border-divider bg-surface-card px-4 py-3 text-left font-normal hover:border-[var(--qs-active-border)] hover:bg-surface-card"
                      >
                        <Star aria-hidden className="size-4 shrink-0 fill-current text-amber" />
                        <span className="min-w-0 flex-1 truncate type-body-lg font-medium text-on-surface">{name}</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <section aria-label={t("welcome.recent")} className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <SectionTitle>{t("welcome.recent")}</SectionTitle>
              <Button variant="ghost" size="sm" onClick={onOpenFolder} className="text-on-surface-variant">
                {t("welcome.openFolder")}
              </Button>
            </div>
            {workspaces.length > 0 ? (
              <ul className="flex flex-col rounded-card border border-divider bg-surface-card p-1.5">
                {workspaces.map((w) => (
                  <li key={w.path} className="group relative">
                    <Button
                      variant="ghost"
                      onClick={() => onOpenWorkspace(w.path)}
                      className="h-auto w-full justify-start gap-3 rounded-md px-3 py-2.5 text-left font-normal transition-colors duration-120 ease-out hover:bg-surface-hover"
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-divider bg-surface-inset text-on-surface-variant transition-colors duration-120 ease-out group-hover:text-primary">
                        <FolderOpen className="size-[18px]" />
                      </span>
                      <span className="min-w-0 flex-1 flex flex-col">
                        <span className="truncate type-body-lg font-medium text-on-surface">{w.name}</span>
                        <span className="truncate font-mono type-label text-on-surface-muted">{w.dir}</span>
                      </span>
                      <Badge variant="outline" className={w.trusted ? "text-emerald" : "text-on-surface-variant"}>
                        {w.trusted ? t("welcome.trusted") : t("welcome.restricted")}
                      </Badge>
                      <span className="shrink-0 type-label text-on-surface-muted group-hover:invisible group-focus-within:invisible">
                        {ago(w.last_opened_at, locale, t)}
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-on-surface-muted transition-transform duration-120 ease-out group-hover:translate-x-0.5 group-hover:text-on-surface" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("welcome.removeRecent", { name: w.name })}
                      onClick={() => onRemoveWorkspace(w.path)}
                      className="absolute right-9 top-1/2 -translate-y-1/2 text-on-surface-muted opacity-0 hover:bg-transparent hover:text-on-surface group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState description={t("welcome.emptyRecent")} />
            )}
          </section>
          </div>

          <aside className="flex flex-col gap-4">
            <section aria-label={t("welcome.quickActions")} className="flex flex-col gap-2">
              <h2 className="flex min-h-7 items-center px-1 type-overline text-on-surface-muted">
                {t("welcome.quickActions")}
              </h2>
              <div className="flex flex-col rounded-card border border-divider bg-surface-card p-1.5">
                <ActionRow icon={<FilePlus2 />} label={t("welcome.newNotebook")} onClick={onNewNotebook}>
                  <Kbd>{shortcuts.newNotebook}</Kbd>
                </ActionRow>
                <ActionRow icon={<FileUp />} label={t("welcome.openNotebook")} onClick={onOpenNotebook}>
                  <Kbd>{shortcuts.openNotebook}</Kbd>
                </ActionRow>
                <ActionRow icon={<FileText />} label={starterExists === undefined ? t("welcome.starter") : starterExists ? t("welcome.openStarter") : t("welcome.createStarter")} onClick={onOpenStarter}>
                  <span className="font-mono type-label text-on-surface-muted">welcome.md</span>
                </ActionRow>
              </div>
            </section>

            {needsAttention && (
              <div
                role="status"
                className="notice-reveal flex flex-col gap-3 rounded-card border border-amber/35 bg-amber-container p-4"
              >
                <p className="flex items-center gap-2 type-body font-semibold text-on-amber-container">
                  <TriangleAlert className="size-4 shrink-0" />
                  {t("welcome.attention")}
                </p>
                <p className="type-label text-on-amber-container/90">
                  {t("welcome.attentionBody")}
                </p>
                <Button
                  variant="surface-panel"
                  size="sm"
                  onClick={onOpenDoctor}
                  className="self-end hover:border-outline hover:bg-surface-panel dark:hover:bg-surface-panel"
                >
                  {t("welcome.checkEnv")}
                </Button>
              </div>
            )}

            <p className="flex items-center gap-2 px-1 type-label text-on-surface-muted">
              <Kbd>{shortcuts.palette}</Kbd> {t("welcome.paletteHint")}
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}

function ActionRow({
  icon,
  label,
  onClick,
  children,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      className="h-auto w-full justify-start gap-3 rounded-md px-2.5 py-2.5 text-left font-normal transition-colors duration-120 ease-out hover:bg-surface-hover"
    >
      <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg border border-divider bg-surface-inset text-primary [&_svg]:size-4">
        {icon}
      </span>
      {/* Long labels wrap so the hint beside them stays inside the card. */}
      <span className="min-w-0 flex-1 type-body leading-snug font-medium whitespace-normal text-on-surface">{label}</span>
      <span className="shrink-0">{children}</span>
    </Button>
  );
}
