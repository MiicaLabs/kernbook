import { useEffect, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { useI18n } from "../../i18n";
import type { ExecutionEvent } from "../../ports";
import { Button } from "../../primitives/button";

export type RichOutputEvent = Extract<ExecutionEvent, { type: "rich_output" }>;

function payloadBlob(output: RichOutputEvent): Blob | null {
  try {
    if (output.encoding === "base64") {
      const bytes = Uint8Array.from(atob(output.data), (c) => c.charCodeAt(0));
      return new Blob([bytes], { type: output.mime });
    }
    // Raster formats are binary; only text formats may arrive as UTF-8.
    return output.mime === "image/svg+xml" ? new Blob([output.data], { type: output.mime }) : null;
  } catch {
    return null;
  }
}

/**
 * A raster image or an SVG shown through an `<img>` on a blob URL. An image context never runs script,
 * `on*` handlers or `<foreignObject>` content and loads nothing external, which is why SVG is not inlined.
 */
export function RichImage({ output }: { output: RichOutputEvent }) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  const [fit, setFit] = useState(true);
  const svg = output.mime === "image/svg+xml";

  useEffect(() => {
    const blob = payloadBlob(output);
    if (!blob) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [output]);

  if (!url) {
    return <p className="px-3 py-2 font-mono text-[13px] text-on-surface-variant">{t("rich.imageUnreadable")}</p>;
  }

  return (
    <div className="flex flex-col items-start gap-1 border-l-2 border-emerald bg-surface-inset p-2">
      <Button
        variant="ghost"
        size="xs"
        aria-pressed={!fit}
        onClick={() => setFit(!fit)}
        className="h-auto gap-1 px-1 text-[11px] text-on-surface-muted hover:text-on-surface"
      >
        {fit ? <Maximize2 /> : <Minimize2 />}
        <span>{fit ? t("rich.actualSize") : t("rich.fitWidth")}</span>
      </Button>
      <div className="max-w-full overflow-auto">
        <img
          src={url}
          alt={svg ? t("rich.svg") : t("rich.image")}
          data-testid={svg ? "rich-output-svg" : "rich-output-image"}
          className={fit ? "max-w-full h-auto" : "max-w-none"}
        />
      </div>
    </div>
  );
}
