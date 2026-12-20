import changelogEn from "../../../../CHANGELOG.md?raw";
import changelogFr from "../../../../docs/CHANGELOG.fr.md?raw";
import { useI18n } from "../i18n";
import { releases } from "../lib/release-notes";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../primitives/accordion";
import { Badge } from "../primitives/badge";
import { ScrollArea } from "../primitives/scroll-area";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../primitives/sheet";
import { StaticMarkdown } from "./markdown/StaticMarkdown";

const RELEASES = { en: releases(changelogEn), fr: releases(changelogFr) };

/** Every release from the bundled changelog in the interface language, newest first and open. */
export function ReleaseNotesSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t, locale } = useI18n();
  const list = RELEASES[locale];
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { dateStyle: "medium", timeZone: "UTC" });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        closeLabel={t("common.close")}
        data-testid="release-notes"
        className="gap-0 rounded-l-3xl border-divider bg-surface-panel shadow-none data-[side=right]:h-[calc(100vh/var(--qs-ui-zoom))] data-[side=right]:w-[420px] data-[side=right]:max-w-[90vw] data-[side=right]:sm:max-w-[420px]"
      >
        <SheetHeader className="gap-1 p-6 pb-3">
          <SheetTitle className="text-[20px] font-semibold tracking-[-0.01em] text-on-surface">{t("status.releaseNotes")}</SheetTitle>
          <SheetDescription className="text-[13px] text-on-surface-muted">{t("releaseNotes.description")}</SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          {list.length === 0 ? (
            <p className="px-6 text-[14px] text-on-surface-variant">{t("status.noReleaseNotes")}</p>
          ) : (
            <Accordion multiple defaultValue={[list[0].version]} className="px-6 pb-6">
              {list.map((release, i) => (
                <AccordionItem key={release.version} value={release.version} data-testid={`release-${release.version}`} className="border-divider">
                  <AccordionTrigger className="py-3 hover:no-underline">
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[14px] text-on-surface">v{release.version}</span>
                        {i === 0 && <Badge className="h-5 rounded-full px-2 text-[11px]">{t("releaseNotes.latest")}</Badge>}
                        {release.version.includes("-") && (
                          <Badge variant="outline" className="h-5 rounded-full border-divider px-2 text-[11px] text-on-surface-variant">
                            {t("releaseNotes.beta")}
                          </Badge>
                        )}
                        {release.date && <span className="text-[12px] font-normal text-on-surface-muted">{date(release.date)}</span>}
                      </span>
                      {release.summary && <span className="text-[13px] font-normal text-on-surface-variant">{release.summary}</span>}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="text-[14px] text-on-surface-variant">
                    <StaticMarkdown source={release.body} />
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          )}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
