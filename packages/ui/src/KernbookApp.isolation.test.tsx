// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mockTransport } from "./context/transport-context";
import { KernbookApp } from "./KernbookApp";
import type { KernbookTransport, OpenedNotebook, VariableInfo } from "./ports";

afterEach(cleanup);

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

const NOTEBOOK_A: OpenedNotebook = {
  path: "/w/a.md",
  default_kernel: "sql",
  crates: [],
  cached_outputs: [],
  cells: [{ kind: "code", id: "s1", language: "sql", source: "CREATE TABLE orders AS SELECT 1", execution_count: null }],
};

const NOTEBOOK_B: OpenedNotebook = {
  path: "/w/b.md",
  default_kernel: "rust",
  crates: [],
  cached_outputs: [],
  cells: [{ kind: "markdown", id: "m1", source: "# Empty" }],
};

describe("notebook isolation", () => {
  it("opens another notebook with no tables or variables left from the first", async () => {
    let hasTable = false;
    const loaded: string[] = [];
    const transport: KernbookTransport = {
      ...mockTransport,
      getRuntimeStatus: async () => ({
        ...(await mockTransport.getRuntimeStatus()),
        workspace_dir: "/w",
        trusted: true,
      }),
      restoreSession: async () => NOTEBOOK_A,
      listWorkspaceFiles: async () => [
        { name: "a.md", path: "/w/a.md", kind: "md" },
        { name: "b.md", path: "/w/b.md", kind: "md" },
      ],
      listWorkspaceTree: async () => [
        { kind: "file", name: "a.md", path: "/w/a.md", file_kind: "md" },
        { kind: "file", name: "b.md", path: "/w/b.md", file_kind: "md" },
      ],
      executeCell: async (_kernel, _code, onEvent) => {
        hasTable = true;
        onEvent({ type: "status", status: "busy" });
        onEvent({ type: "status", status: "idle" });
        onEvent({ type: "completed", duration_ms: 1 });
      },
      listVariables: async (): Promise<VariableInfo[]> =>
        hasTable
          ? [{ name: "orders", var_type: "table", value_preview: "1 cols · 1 rows", source: "duckdb" }]
          : [],
      loadNotebook: async (path) => {
        loaded.push(path);
        hasTable = false;
        return path === "/w/b.md" ? NOTEBOOK_B : NOTEBOOK_A;
      },
    };

    render(<KernbookApp transport={transport} />);
    await screen.findByTestId("sidebar-right");
    fireEvent.click(screen.getByTestId("cell-run"));
    expect(await screen.findByText("orders")).toBeTruthy();

    fireEvent.click(await screen.findByText("b.md"));
    await waitFor(() => expect(loaded).toEqual(["/w/b.md"]));
    await waitFor(() => expect(screen.queryByText("orders")).toBeNull());
    expect(await screen.findByText(/No variables or tables yet/)).toBeTruthy();
  });
});
