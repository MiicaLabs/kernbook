import type { ReactNode } from "react";
import { ChevronDown, Lock, Play, RefreshCw, Square } from "lucide-react";
import { Badge, Button } from "../../kit";
import { useI18n } from "../../i18n";
import { shortcutLabel } from "../../lib/shortcuts";
import { Kbd } from "../../primitives/kbd";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../../primitives/dropdown-menu";
import { LANGUAGE_MENU, LANGUAGE_META, type CellLanguage } from "./languages";

const MENU_ORDER: CellLanguage[] = ["rust", "python", "sql", "ts", "js", "go"];

/** The cell's header: drag handle, Run or Stop, the language menu, and the running, stale and read-only status. */
export function CellHeader({
  language,
  dragHandle,
  trusted,
  running,
  stale,
  failed,
  readonly,
  elapsedMs,
  onRun,
  onStop,
  onChangeLanguage,
}: {
  language: CellLanguage;
  dragHandle?: ReactNode;
  trusted: boolean;
  running: boolean;
  stale: boolean;
  /** The shown run ended in an error, which replaces the stale pill. */
  failed: boolean;
  readonly: boolean;
  elapsedMs: number;
  onRun: () => void;
  onStop: () => void;
  onChangeLanguage: (lang: CellLanguage) => void;
}) {
  const { t } = useI18n();
  const langMeta = LANGUAGE_META[language];
  return (
    <header className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        {dragHandle}
        {running ? (
          <Button variant="quiet" size="pill-xs" onClick={onStop} className="px-2">
            <Square className="w-3 h-3" />
            <span>{t("cell.stop")}</span>
            <Kbd>{shortcutLabel("interrupt")}</Kbd>
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            disabled={!trusted}
            onClick={onRun}
            data-testid="cell-run"
            aria-label={stale ? t("cell.rerun") : t("cell.run")}
            className="w-6 h-6 rounded-full text-primary hover:bg-surface-hover disabled:opacity-40"
          >
            {!trusted ? (
              <Lock className="w-3.5 h-3.5 text-on-surface-muted" />
            ) : stale ? (
              <RefreshCw className="w-3.5 h-3.5 text-amber" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full type-caption font-medium cursor-pointer hover:opacity-90 transition-opacity ${langMeta.pillClass}`}
          >
            <span>{langMeta.label}</span>
            <ChevronDown className="w-3 h-3" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-[150px]">
            {MENU_ORDER.map((lang) => (
              <DropdownMenuItem key={lang} onClick={() => onChangeLanguage(lang)}>
                {t(LANGUAGE_MENU[lang])}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {running && (
          <span
            role="status"
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-container text-on-amber-container type-caption font-medium tabular-nums"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber" />
            <span>{t("cell.running", { seconds: (elapsedMs / 1000).toFixed(1) })}</span>
          </span>
        )}

        {!running && !failed && stale && (
          <span
            role="status"
            className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-container text-on-amber-container type-caption font-medium"
          >
            {t("cell.stale")}
          </span>
        )}

        {readonly && (
          <Badge variant="outline" data-testid="cell-readonly" className="gap-1 border-divider type-caption text-on-surface-variant">
            <Lock aria-hidden className="size-3" />
            {t("cellActions.readonly")}
          </Badge>
        )}
      </div>
    </header>
  );
}
