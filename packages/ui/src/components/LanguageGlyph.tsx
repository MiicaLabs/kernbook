import type { CellLanguage } from "./CodeCell";
import { cn } from "../lib/utils";

/** Each runtime keeps its own two-color identity on every theme; never collapse them to one accent. */
export const LANGUAGE_GLYPHS: Record<CellLanguage, { mark: string; gradient: string }> = {
  rust: { mark: "Rs", gradient: "linear-gradient(135deg, #FF8100 0%, #F3C033 100%)" },
  python: { mark: "Py", gradient: "linear-gradient(135deg, #21D789 0%, #F0EB18 100%)" },
  sql: { mark: "DB", gradient: "linear-gradient(135deg, #08DEAA 0%, #0047FD 100%)" },
  ts: { mark: "TS", gradient: "linear-gradient(135deg, #22D3EE 0%, #18A3FA 100%)" },
  js: { mark: "JS", gradient: "linear-gradient(135deg, #18A3FA 0%, #22D3EE 100%)" },
  go: { mark: "Go", gradient: "linear-gradient(135deg, #00D8C6 0%, #4F46E5 100%)" },
};

/** The runtime's chromatic tile: a gradient square with its two-letter mark. */
export function LanguageGlyph({ language, size = 20, className }: { language: CellLanguage; size?: number; className?: string }) {
  const glyph = LANGUAGE_GLYPHS[language];
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center justify-center rounded-[6px] font-semibold leading-none text-black", className)}
      style={{ width: size, height: size, background: glyph.gradient, fontSize: Math.round(size * 0.42) }}
    >
      {glyph.mark}
    </span>
  );
}
