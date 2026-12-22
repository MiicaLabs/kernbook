import { useCallback, useMemo, useRef, type RefObject } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { go } from "@codemirror/lang-go";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { useI18n } from "../../i18n";
import { codeMirrorTheme } from "../../lib/codemirror-theme";
import { usePreferences } from "../../lib/preferences-context";
import type { CellLanguage } from "./languages";

const EXTENSIONS: Record<CellLanguage, () => Extension> = {
  rust,
  python,
  sql,
  ts: () => javascript({ typescript: true }),
  js: () => javascript(),
  go,
};

/** The cell's CodeMirror editor: language, Quiet Studio theme, Shift/Mod-Enter to run and the editor preferences. */
export function CellEditor({
  language,
  code,
  autoFocus,
  readonly,
  forceLineNumbers,
  runRef,
  onChange,
}: {
  language: CellLanguage;
  code: string;
  autoFocus: boolean;
  readonly: boolean;
  /** Shows line numbers even when the preference hides them, such as while an error points at a line. */
  forceLineNumbers: boolean;
  /** The latest run of the cell, called by the run shortcut. */
  runRef: RefObject<() => Promise<boolean>>;
  onChange: (code: string) => void;
}) {
  const { t } = useI18n();
  const prefs = usePreferences();
  // CodeMirror reconfigures the whole editor whenever `onChange`, `extensions` or `basicSetup` change identity,
  // so they stay stable across the renders that typing, the run timer and streamed output cause.
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const onEditorChange = useCallback((next: string) => changeRef.current(next), []);

  const lineNumbers = prefs.showLineNumbers || forceLineNumbers;
  const basicSetup = useMemo(() => ({ lineNumbers, foldGutter: false, highlightActiveLine: false }), [lineNumbers]);
  const placeholderText = language === "sql" ? t("cell.placeholderSql") : t("cell.placeholderCode");
  const extensions = useMemo(
    () => [
      EXTENSIONS[language](),
      codeMirrorTheme,
      // Highest precedence: the default Enter bindings would add a line before the cell runs.
      Prec.highest(
        keymap.of(
          ["Shift-Enter", "Mod-Enter"].map((key) => ({
            key,
            run: () => {
              void runRef.current();
              return true;
            },
          })),
        ),
      ),
      placeholder(placeholderText),
      EditorState.tabSize.of(prefs.tabSize),
      ...(prefs.wordWrap ? [EditorView.lineWrapping] : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runRef is a stable ref
    [language, placeholderText, prefs.tabSize, prefs.wordWrap],
  );

  return (
    <CodeMirror
      data-cell-source
      value={code}
      autoFocus={autoFocus}
      onChange={onEditorChange}
      editable={!readonly}
      readOnly={readonly}
      // The default light theme paints a white editor; the Quiet Studio theme replaces it.
      theme="none"
      extensions={extensions}
      basicSetup={basicSetup}
      className="type-code [&_.cm-editor.cm-focused]:outline-none"
    />
  );
}
