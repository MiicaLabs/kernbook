export type ExecutionEvent =
  | { type: "status"; status: "starting" | "busy" | "idle" }
  | { type: "stream"; stream: "stdout" | "stderr"; text: string }
  | { type: "execute_result"; execution_count: number; data: Record<string, unknown> }
  | { type: "display_data"; data: Record<string, unknown> }
  | { type: "table"; columns: string[]; rows: string[][]; total_rows: number; truncated: boolean }
  /**
   * A rich MIME output the host already validated and capped. `data` is UTF-8 text, or base64 when `encoding` is
   * "base64" (raster images). `application/json` carries `{ "columns": string[], "rows": string[][] }`.
   * Cached or not, the UI still sanitizes it at render time.
   */
  | {
      type: "rich_output";
      mime: RichMime;
      data: string;
      encoding: "utf8" | "base64";
      truncated: boolean;
      /** Size of the payload before truncation; null when nothing was cut. */
      original_bytes: number | null;
    }
  | { type: "error"; ename: string; evalue: string; traceback: string[] }
  | { type: "completed"; duration_ms: number };

export type RichMime =
  | "application/json"
  | "text/html"
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/svg+xml";

/** Where a cell sits, so the host can cache its run. */
export interface CellRef {
  notebookPath: string;
  /** Position of the cell in the notebook. */
  cellIndex: number;
}

/** A kernel variable, or a table or view of the SQL engine. */
export interface VariableInfo {
  name: string;
  var_type: string;
  /** Empty when the engine cannot show a value without evaluating it (Rust). */
  value_preview: string;
  source: "duckdb" | "python" | "rust";
}
