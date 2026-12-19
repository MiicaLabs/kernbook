import { useEffect, useState } from "react";
import { Braces, ChevronUp, Megaphone, ScrollText } from "lucide-react";
import changelog from "../../../../CHANGELOG.md?raw";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { releaseNotes } from "../lib/release-notes";
import { Button } from "../primitives/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../primitives/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../primitives/dropdown-menu";
import type { CellLanguage } from "./CodeCell";
import { LanguageGlyph } from "./LanguageGlyph";
import { StaticMarkdown } from "./markdown/StaticMarkdown";

/** Kernels a notebook can default to, as the `kernelspec` name the `.md` front matter stores. */
const KERNELS: { name: string; language: CellLanguage; label: string }[] = [
  { name: "rust", language: "rust", label: "Rust" },
  { name: "python", language: "python", label: "Python" },
  { name: "sql", language: "sql", label: "SQL" },
  { name: "typescript", language: "ts", label: "TypeScript" },
  { name: "javascript", language: "js", label: "JavaScript" },
  { name: "go", language: "go", label: "Go" },
];

const kernelOf = (name: string) => KERNELS.find((k) => name.startsWith(k.name)) ?? KERNELS[0];

const ITEM = "h-5 gap-1.5 rounded-full px-2 text-[11px] font-normal text-on-surface-variant hover:bg-surface-hover hover:text-on-surface";

/**
 * The 28px bar under the window: Variables and Logs on the left; the last run, the notebook's kernel and the
 * release notes on the right. With no notebook open only the release notes remain.
 */
export function StatusBar({
  notebook,
  activeKernel,
  kernelReady,
  defaultKernel,
  onChangeKernel,
  lastRun,
  onShowVariables,
  onShowLogs,
}: {
  notebook: boolean;
  /** The kernel running now, when there is one. */
  activeKernel: string | null;
  /** The active kernel answers; it is still starting otherwise. */
  kernelReady: boolean;
  /** The notebook's `kernelspec` name. */
  defaultKernel: string;
  onChangeKernel: (name: string) => void;
  lastRun: { at: Date; ok: boolean } | null;
  onShowVariables: () => void;
  onShowLogs: () => void;
}) {
  const { t, locale } = useI18n();
  const transport = useTransport();
  const [notesOpen, setNotesOpen] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    transport.getAppVersion().then(setVersion, () => setVersion(null));
  }, [transport]);
  const notes = releaseNotes(changelog, version);
  const active = activeKernel ? kernelOf(activeKernel) : null;

  return (
    <footer data-testid="status-bar" className="flex h-7 shrink-0 items-center justify-between gap-3 border-t border-divider bg-surface-panel px-3 text-[11px] select-none">
      <div className="flex items-center gap-1">
        {notebook && (
          <>
            <Button variant="ghost" onClick={onShowVariables} className={ITEM}>
              <Braces className="size-3" />
              {t("status.variables")}
            </Button>
            <Button variant="ghost" onClick={onShowLogs} className={ITEM}>
              <ScrollText className="size-3" />
              {t("status.logs")}
            </Button>
          </>
        )}
      </div>
      <div className="flex items-center gap-1">
        {notebook && lastRun && (
          <span
            data-testid="status-last-run"
            title={t("status.lastRun")}
            className={`px-2 font-mono tabular-nums ${lastRun.ok ? "text-emerald" : "text-on-error-container"}`}
          >
            {lastRun.ok ? "✓" : "✗"} {lastRun.at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
        {notebook && (
          <DropdownMenu>
            <DropdownMenuTrigger aria-label={t("status.kernel")} className={`inline-flex items-center ${ITEM}`}>
              <span
                aria-hidden
                className={`size-2 rounded-full ${active && kernelReady ? "bg-emerald kernel-breathe" : active ? "bg-amber" : "bg-on-surface-muted"}`}
              />
              {active && <LanguageGlyph language={active.language} size={14} className="rounded-[4px]" />}
              <span>{active ? active.label : t("app.noKernel")}</span>
              <ChevronUp className="size-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="w-max min-w-52 rounded-2xl">
              <DropdownMenuGroup>
              <DropdownMenuLabel className="text-[11px] text-on-surface-muted">{t("status.defaultKernelTitle")}</DropdownMenuLabel>
              {KERNELS.map((k) => (
                <DropdownMenuItem key={k.name} onClick={() => onChangeKernel(k.name)}>
                  <LanguageGlyph language={k.language} size={16} className="rounded-[4px]" />
                  {k.label}
                  {kernelOf(defaultKernel).name === k.name && <span className="ml-auto text-on-surface-muted">✓</span>}
                </DropdownMenuItem>
              ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button variant="ghost" onClick={() => setNotesOpen(true)} className={ITEM}>
          <Megaphone className="size-3" />
          {t("status.releaseNotes")}
        </Button>
      </div>

      <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
        {/* A drawer on the right edge: the dialog's centering is replaced, its focus trap and Escape are kept. */}
        <DialogContent
          closeLabel={t("common.close")}
          className="top-0 right-0 left-auto h-full max-h-none w-[420px] max-w-[90vw] translate-x-0 translate-y-0 content-start overflow-y-auto rounded-none rounded-l-3xl border-l border-divider bg-surface-panel p-6 sm:max-w-[420px] data-open:slide-in-from-right-8 data-open:zoom-in-100 data-closed:zoom-out-100"
        >
          <DialogHeader>
            <DialogTitle className="text-[20px] font-semibold tracking-[-0.01em]">{t("status.releaseNotes")}</DialogTitle>
            {notes && <p className="font-mono text-[13px] text-on-surface-muted">kernbook {notes.version}</p>}
          </DialogHeader>
          <div className="text-[14px] text-on-surface-variant">
            {notes ? <StaticMarkdown source={notes.body} /> : <p>{t("status.noReleaseNotes")}</p>}
          </div>
        </DialogContent>
      </Dialog>
    </footer>
  );
}
