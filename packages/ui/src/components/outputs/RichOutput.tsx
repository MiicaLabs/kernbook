import { useI18n } from "../../i18n";
import type { ExecutionEvent } from "../../ports";
import { RichHtml } from "./RichHtml";
import { RichImage, type RichOutputEvent } from "./RichImage";
import { parseTablePayload, RichTable } from "./RichTable";

export type { RichOutputEvent } from "./RichImage";

const MIME_KEYS = ["text/html", "image/svg+xml", "image/png", "image/jpeg", "image/webp"] as const;
const TEXT = "px-3 py-2 [font-family:var(--qs-code-font)] text-[13px] text-on-surface-variant";

/** Turns a Jupyter `display_data` bundle into the richest output kernbook can render, or null. */
export function richFromDisplayData(data: Record<string, unknown>): RichOutputEvent | null {
  for (const mime of MIME_KEYS) {
    const value = data[mime];
    const text = Array.isArray(value) ? value.join("") : value;
    if (typeof text !== "string" || text === "") continue;
    const binary = mime.startsWith("image/") && mime !== "image/svg+xml";
    return { type: "rich_output", mime, data: text, encoding: binary ? "base64" : "utf8", truncated: false, original_bytes: null };
  }
  return null;
}

function Body({ output, trusted }: { output: RichOutputEvent; trusted: boolean }) {
  const { t } = useI18n();
  switch (output.mime) {
    case "application/json": {
      const table = parseTablePayload(output.data);
      return table ? <RichTable table={table} /> : <p className={TEXT}>{t("rich.unreadable")}</p>;
    }
    case "text/html":
      return <RichHtml html={output.data} trusted={trusted} />;
    case "image/png":
    case "image/jpeg":
    case "image/webp":
    case "image/svg+xml":
      return <RichImage output={output} />;
    default:
      return <p className={TEXT}>{t("rich.unsupported")}</p>;
  }
}

/** One rich output of a cell, sanitized at render whether it is fresh or restored from the cache. */
export function RichOutput({ output, trusted }: { output: ExecutionEvent & { type: "rich_output" }; trusted: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-1">
      {output.truncated && (
        <p data-testid="rich-output-truncated" role="status" className="bg-amber-container px-3 py-1 text-[11px] text-on-amber-container">
          {t("rich.truncated")}
          {output.original_bytes !== null && t("rich.truncatedSize", { bytes: output.original_bytes.toLocaleString() })}
          {t("rich.truncatedTail")}
        </p>
      )}
      <Body output={output} trusted={trusted} />
    </div>
  );
}
