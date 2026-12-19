import { Database } from "lucide-react";
import { siGo, siJavascript, siPython, siRust, siTypescript, type SimpleIcon } from "simple-icons";
import type { CellLanguage } from "./CodeCell";
import { cn } from "../lib/utils";

/**
 * Each runtime's own logo, in its brand color. Rust's brand color is black, so it takes the text color
 * to stay visible on the dark themes. SQL has no single logo: a database glyph stands for it.
 */
const LOGOS: Record<Exclude<CellLanguage, "sql">, { icon: SimpleIcon; color?: string }> = {
  rust: { icon: siRust, color: "currentColor" },
  python: { icon: siPython },
  ts: { icon: siTypescript },
  js: { icon: siJavascript },
  go: { icon: siGo },
};

/** The logo of a runtime, `size` px square. */
export function LanguageGlyph({ language, size = 20, className }: { language: CellLanguage; size?: number; className?: string }) {
  if (language === "sql") {
    return <Database aria-hidden className={cn("shrink-0 text-sky", className)} style={{ width: size, height: size }} />;
  }
  const { icon, color } = LOGOS[language];
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} className={cn("shrink-0", className)} fill={color ?? `#${icon.hex}`}>
      <path d={icon.path} />
    </svg>
  );
}
