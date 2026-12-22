import type { KernelTransport, VariableInfo } from "../../ports";
import { mockKernels } from "./doctor";
import { mock, poolListeners, setMockPool } from "./state";

export const mockKernel: KernelTransport = {
  discoverKernels: async () => mockKernels(),
  getRuntimeStatus: async () => ({
    workspace_dir: "/Users/demo/notebooks",
    rustc_version: "rustc (mock)",
    active_kernel: mock.kernel,
    kernel_ready: mock.kernel !== null,
    trusted: mock.trusted,
    broad_workspace: false,
    sql_ready: mock.sql,
  }),
  triggerPostPaintPrewarm: async () => {},
  getPoolState: async () => mock.pool,
  setPrewarmPreference: async (enabled) =>
    setMockPool({
      prewarm_enabled: enabled,
      rust: enabled ? { state: "cold" } : { state: "disabled", reason: "preference" },
    }),
  getKernelTiming: async () => mock.pool.timing,
  onPoolStateChanged: (cb) => {
    poolListeners.add(cb);
    return () => void poolListeners.delete(cb);
  },
  getRustCacheStatus: async () => ({ bytes: mock.cacheBytes, exists: mock.cacheBytes > 0 }),
  clearRustCache: async () => {
    const freed = mock.cacheBytes;
    mock.cacheBytes = 0;
    return freed;
  },
  executeCell: async (kernelName, _code, onEvent) => {
    onEvent({ type: "status", status: "busy" });
    await new Promise((r) => setTimeout(r, 250));
    if (kernelName === "sql") {
      mock.sql = true;
      onEvent({
        type: "table",
        columns: ["region", "orders", "revenue"],
        rows: [
          ["EMEA", "1204", "98213.50"],
          ["AMER", "2310", "180442.10"],
          ["APAC", "NULL", "75120.00"],
        ],
        total_rows: 3,
        truncated: false,
      });
      onEvent({ type: "status", status: "idle" });
      onEvent({ type: "completed", duration_ms: 12 });
      return;
    }
    onEvent({
      type: "stream",
      stream: "stdout",
      text: "sampled 5 edge requests\n",
    });
    onEvent({
      type: "execute_result",
      execution_count: 1,
      data: { "text/plain": "p50=13.5ms  avg=14.20ms" },
    });
    onEvent({ type: "status", status: "idle" });
    onEvent({ type: "completed", duration_ms: 142 });
  },
  clearCellOutput: async () => {},
  interruptKernel: async () => {},
  startKernel: async (name) => void (mock.kernel = name),
  restartKernel: async () => {},
  listVariables: async () => {
    const found: VariableInfo[] = [];
    if (mock.sql) {
      found.push({
        name: "orders",
        var_type: "table",
        value_preview: "3 cols · 3 rows",
        source: "duckdb",
      });
    }
    if (mock.kernel) {
      found.push({
        name: "x",
        var_type: mock.kernel === "rust" ? "i32" : "int",
        value_preview: mock.kernel === "rust" ? "" : "42",
        source: mock.kernel === "rust" ? "rust" : "python",
      });
    }
    return found;
  },
  resetSql: async () => void (mock.sql = false),
  stopKernel: async () => {
    mock.kernel = null;
    mock.sql = false;
  },
};
