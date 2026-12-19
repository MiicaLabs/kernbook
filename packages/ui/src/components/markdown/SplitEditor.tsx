import { useRef, type ComponentType } from "react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Sigma,
  Table,
  X,
} from "lucide-react";
import { useI18n, type TranslationKey } from "../../i18n";
import { Button } from "../../primitives/button";
import { Textarea } from "../../primitives/textarea";
import { applyFormat, type FormatOp } from "./split-format";
import { StaticMarkdown } from "./StaticMarkdown";

const TOOLS: { key: TranslationKey; icon: ComponentType<{ className?: string }>; op: FormatOp }[] = [
  { key: "split.h1", icon: Heading1, op: { kind: "line", prefix: "# " } },
  { key: "split.h2", icon: Heading2, op: { kind: "line", prefix: "## " } },
  { key: "split.h3", icon: Heading3, op: { kind: "line", prefix: "### " } },
  { key: "split.bold", icon: Bold, op: { kind: "wrap", before: "**", after: "**", placeholder: "bold" } },
  { key: "split.italic", icon: Italic, op: { kind: "wrap", before: "_", after: "_", placeholder: "italic" } },
  { key: "split.code", icon: Code, op: { kind: "wrap", before: "`", after: "`", placeholder: "code" } },
  { key: "split.link", icon: Link, op: { kind: "wrap", before: "[", after: "](https://)", placeholder: "link" } },
  { key: "split.quote", icon: Quote, op: { kind: "line", prefix: "> " } },
  { key: "split.ordered", icon: ListOrdered, op: { kind: "line", prefix: "1. " } },
  { key: "split.bullets", icon: List, op: { kind: "line", prefix: "- " } },
  { key: "split.tasks", icon: ListChecks, op: { kind: "line", prefix: "- [ ] " } },
  { key: "split.rule", icon: Minus, op: { kind: "block", text: "---\n" } },
  { key: "split.math", icon: Sigma, op: { kind: "wrap", before: "$", after: "$", placeholder: "x^2" } },
  { key: "split.table", icon: Table, op: { kind: "block", text: "| Column | Column |\n| - | - |\n| | |\n" } },
];

/** The `.md` source on the left, its live preview on the right, and a formatting bar above both. */
export function SplitEditor({ value, onChange, onClose }: { value: string; onChange: (value: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const area = useRef<HTMLTextAreaElement>(null);

  const format = (op: FormatOp) => {
    const el = area.current;
    if (!el) return;
    const edit = applyFormat(value, el.selectionStart, el.selectionEnd, op);
    onChange(edit.text);
    // The selection is restored once React has written the new value.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(edit.start, edit.end);
    });
  };

  return (
    <div data-testid="markdown-split" className="panel-unfold flex flex-col gap-2">
      <div role="toolbar" aria-label={t("split.toolbar")} className="flex flex-wrap items-center gap-0.5 rounded-full border border-divider bg-surface-panel px-1.5 py-0.5">
        {TOOLS.map((tool) => (
          <Button
            key={tool.key}
            variant="ghost"
            size="icon-xs"
            title={t(tool.key)}
            aria-label={t(tool.key)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => format(tool.op)}
            className="text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
          >
            <tool.icon />
          </Button>
        ))}
        <span className="flex-1" />
        <Button variant="ghost" size="xs" onClick={onClose} className="gap-1 text-on-surface-variant hover:text-on-surface">
          <X />
          {t("split.close")}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Textarea
          ref={area}
          value={value}
          aria-label={t("mdcell.rawAriaLabel")}
          placeholder={t("mdcell.rawPlaceholder")}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-40 font-mono text-[13px] leading-relaxed bg-surface-inset"
        />
        <div aria-label={t("split.preview")} className="min-h-40 overflow-auto rounded-md border border-divider px-3 py-2">
          <StaticMarkdown source={value} />
        </div>
      </div>
    </div>
  );
}
