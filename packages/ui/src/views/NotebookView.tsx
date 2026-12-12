import { useState } from "react";
import { CodeCell, type CellLanguage } from "../components/CodeCell";
import type { NotebookDocument } from "../ports";

const toLanguage = (l: string): CellLanguage =>
  l.startsWith("python") ? "python" : l === "sql" ? "sql" : "rust";

function MarkdownBlock({ source }: { source: string }) {
  const heading = /^#{1,6}\s+(.*)\n?([\s\S]*)$/.exec(source);
  return (
    <section className="px-2">
      {heading ? (
        <>
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface mb-1">
            {heading[1]}
          </h1>
          <p className="text-[14px] leading-[22px] text-on-surface-variant max-w-prose whitespace-pre-wrap">
            {heading[2]}
          </p>
        </>
      ) : (
        <p className="text-[14px] leading-[22px] text-on-surface-variant max-w-prose whitespace-pre-wrap">
          {source}
        </p>
      )}
    </section>
  );
}

function InsertRow({
  indent,
  onInsert,
}: {
  indent: boolean;
  onInsert: (lang: CellLanguage) => void;
}) {
  const button =
    "px-2.5 py-0.5 rounded-full bg-surface-panel border border-divider text-on-surface-variant hover:text-primary hover:border-outline text-[11px] font-medium transition-colors";
  return (
    <div
      className={`${indent ? "pl-10" : ""} group flex items-center gap-3 py-0.5 select-none`}
      aria-label="Insert cell"
    >
      <div className="flex-1 h-px border-t border-divider opacity-40 group-hover:opacity-100 transition-opacity" />
      <div className="inline-flex items-center gap-1.5 opacity-60 group-hover:opacity-100 transition-opacity">
        <button type="button" onClick={() => onInsert("rust")} className={button}>
          + Code
        </button>
        <button type="button" onClick={() => onInsert("sql")} className={button}>
          + SQL
        </button>
      </div>
      <div className="flex-1 h-px border-t border-divider opacity-40 group-hover:opacity-100 transition-opacity" />
    </div>
  );
}

export function NotebookView({
  trusted,
  doc,
  showCounters,
  fullWidth,
  onUpdateCell,
  onInsertCell,
  onDeleteCell,
  onRunEnd,
  registerRun,
}: {
  trusted: boolean;
  doc: NotebookDocument;
  showCounters: boolean;
  fullWidth: boolean;
  onUpdateCell: (id: string, patch: { source?: string; language?: string }) => void;
  onInsertCell: (afterIndex: number, lang: CellLanguage) => void;
  onDeleteCell: (id: string) => void;
  onRunEnd: () => void;
  registerRun: (id: string, run: (() => Promise<boolean>) | null) => void;
}) {
  const [focusedId, setFocusedId] = useState("");
  let codeIndex = 0;

  return (
    <div
      className="mx-auto flex flex-col gap-4"
      style={{ maxWidth: fullWidth ? "100%" : 860 }}
    >
      {doc.cells.length === 0 && <InsertRow indent={false} onInsert={(l) => onInsertCell(-1, l)} />}

      {doc.cells.map((cell, idx) => (
        <div key={cell.id} className="flex flex-col gap-3">
          {cell.kind === "markdown" ? (
            <MarkdownBlock source={cell.source} />
          ) : (
            <CodeCell
              index={++codeIndex}
              cell={{ id: cell.id, language: toLanguage(cell.language), code: cell.source }}
              focused={focusedId === cell.id}
              trusted={trusted}
              showCounter={showCounters}
              onFocus={() => setFocusedId(cell.id)}
              onRunEnd={onRunEnd}
              registerRun={registerRun}
              onChangeCode={(source) => onUpdateCell(cell.id, { source })}
              onChangeLanguage={(language) => onUpdateCell(cell.id, { language })}
              onDelete={() => onDeleteCell(cell.id)}
            />
          )}
          <InsertRow indent={showCounters} onInsert={(l) => onInsertCell(idx, l)} />
        </div>
      ))}
    </div>
  );
}
