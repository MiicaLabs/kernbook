import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import { Button } from "../../primitives/button";
import { frameDocument, sanitizeHtml } from "./sanitizeHtml";

/**
 * HTML output behind two barriers: DOMPurify at every render (cached output is never trusted), then an iframe
 * with an empty `sandbox`, so no script, no same-origin access, no forms and no popups.
 */
export function RichHtml({ html, trusted }: { html: string; trusted: boolean }) {
  const transport = useTransport();
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  const show = trusted || revealed;
  const clean = useMemo(() => (show ? sanitizeHtml(html) : null), [html, show]);

  if (!clean) {
    return (
      <div className="flex items-center gap-3 border-l-2 border-amber bg-surface-inset px-3 py-2 text-[12px] text-on-surface-variant">
        <span>{t("rich.htmlHidden")}</span>
        <Button variant="outline" size="xs" onClick={() => setRevealed(true)} className="border-divider bg-surface-panel text-on-surface">
          {t("rich.htmlPreview")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="h-[240px] min-h-[80px] max-h-[640px] resize-y overflow-auto border-l-2 border-emerald bg-surface-inset">
        <iframe
          sandbox=""
          title={t("rich.htmlTitle")}
          srcDoc={frameDocument(clean.html)}
          data-testid="rich-output-html-frame"
          referrerPolicy="no-referrer"
          className="h-full w-full border-0"
        />
      </div>
      {clean.links.length > 0 && (
        <ul aria-label="Links in this output" className="flex flex-wrap gap-x-3 gap-y-0.5 px-1 text-[11px]">
          {clean.links.map((url) => (
            <li key={url} className="min-w-0">
              <Button
                variant="link"
                size="xs"
                title={url}
                onClick={() => void transport.openExternalUrl(url)}
                className="h-auto max-w-[320px] gap-1 px-0 text-[11px]"
              >
                <ExternalLink />
                <span className="truncate">{url}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
