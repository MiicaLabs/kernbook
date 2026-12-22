import { ChevronDown, Lock, Play, Save, Square } from "lucide-react";
import { useI18n } from "../i18n";
import { Badge, Button } from "../kit";
import { shortcutLabel } from "../lib/shortcuts";
import type { NotebookDocument } from "../ports";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../primitives/dropdown-menu";
import { ShortcutTip } from "./ShortcutTip";
import type { CellRunner } from "./use-cell-runner";

/** The title bar's notebook actions: the unsaved badge, Save, Save As and the Run All split button. */
export function NotebookActions({
  doc,
  dirty,
  onSave,
  trusted,
  runner,
  activeCellId,
}: {
  doc: NotebookDocument | null;
  dirty: boolean;
  onSave: (saveAs?: boolean) => void;
  trusted: boolean;
  runner: Pick<CellRunner, "runAll" | "runningAll" | "interrupt">;
  activeCellId: string;
}) {
  const { t } = useI18n();
  const { runAll, runningAll, interrupt } = runner;
  return (
    <>
      {doc && (
        <>
          {(dirty || !doc.path) && (
            <Badge variant="soft" tone="warning" size="md" className="hidden xl:inline-flex">
              {t("app.unsaved")}
            </Badge>
          )}
          <ShortcutTip label={t("app.save")} keys={shortcutLabel("save")}>
            <Button
              variant="surface-inset"
              size="toolbar"
              disabled={!dirty && !!doc.path}
              onClick={() => onSave()}
              aria-label={t("app.save")}
              className="hover:border-outline"
            >
              <Save className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{t("app.save")}</span>
            </Button>
          </ShortcutTip>
          <ShortcutTip label={t("app.saveAs")} keys={shortcutLabel("saveAs")}>
            <Button variant="quiet" size="toolbar" onClick={() => onSave(true)} className="hidden px-2.5 xl:inline-flex">
              {t("app.saveAs")}
            </Button>
          </ShortcutTip>
        </>
      )}

      {/* One pill split in two: both halves share its height, and a thin line separates them. */}
      <div className="flex h-7 items-stretch overflow-hidden rounded-full bg-primary">
        <Button
          disabled={!trusted}
          aria-label={runningAll ? t("app.stop") : t("app.runAllCells")}
          onClick={runningAll ? interrupt : () => void runAll()}
          className="h-full rounded-none bg-primary pr-2.5 pl-3 type-label text-on-primary hover:bg-primary hover:opacity-90"
        >
          {runningAll ? (
            <Square className="w-3.5 h-3.5" />
          ) : trusted ? (
            <Play className="w-3.5 h-3.5" />
          ) : (
            <Lock className="w-3.5 h-3.5" />
          )}
          <span className="hidden lg:inline">{runningAll ? t("app.stop") : t("app.runAll")}</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={!trusted || runningAll}
            aria-label={t("app.runOptions")}
            className="inline-flex h-full items-center border-l border-on-primary/30 bg-primary pr-2 pl-1.5 text-on-primary outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-on-primary/60 focus-visible:ring-inset disabled:opacity-50"
          >
            <ChevronDown className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52 rounded-2xl">
            <DropdownMenuItem onClick={() => void runAll("all")}>{t("app.runAll")}</DropdownMenuItem>
            <DropdownMenuItem disabled={!activeCellId} onClick={() => void runAll("above")}>
              {t("app.runAbove")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void runAll("fromHere")}>{t("app.runFromHere")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}
