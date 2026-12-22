// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../../context/transport-context";
import { RuntimeMissingError, type ExecutionEvent, type KernbookTransport } from "../../ports";
import { useCellRun, type CellRunOptions } from "./use-cell-run";

const wrap = (transport: KernbookTransport) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <TransportProvider transport={transport}>{children}</TransportProvider>;
  };

const options = (over: Partial<CellRunOptions> = {}): CellRunOptions => ({
  notebookPath: "",
  cellIndex: 0,
  cell: { id: "c1", language: "python", code: "print(1)" },
  trusted: true,
  ...over,
});

const emitting = (events: ExecutionEvent[]): KernbookTransport => ({
  ...mockTransport,
  executeCell: async (_kernel, _code, onEvent) => {
    events.forEach(onEvent);
  },
});

describe("useCellRun", () => {
  it("streams output without ANSI codes, reports success and marks later edits stale", async () => {
    const onRunEnd = vi.fn();
    const transport = emitting([
      { type: "stream", stream: "stdout", text: "\u001b[31mred\u001b[0m\nplain\n" },
      { type: "stream", stream: "stderr", text: "warn\n" },
      { type: "completed", duration_ms: 12 } as ExecutionEvent,
    ]);
    const { result } = renderHook(() => useCellRun(options({ onRunEnd })), { wrapper: wrap(transport) });
    expect(result.current.hasRun).toBe(false);
    act(() => result.current.markEdited());
    expect(result.current.stale).toBe(false);

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.run();
    });
    expect(ok).toBe(true);
    expect(onRunEnd).toHaveBeenCalledWith(true);
    expect(result.current.outputLines).toEqual(["red", "plain"]);
    expect(result.current.stderrLines).toEqual(["warn"]);
    expect(result.current.durationMs).toBe(12);
    expect(result.current.hasRun).toBe(true);

    act(() => result.current.markEdited());
    expect(result.current.stale).toBe(true);

    act(() => result.current.clearOutput());
    expect(result.current.hasRun).toBe(false);
    expect(result.current.stale).toBe(false);
    expect(result.current.outputLines).toEqual([]);
  });

  it("refuses to run an untrusted cell", async () => {
    const executeCell = vi.fn(async () => {});
    const { result } = renderHook(() => useCellRun(options({ trusted: false })), {
      wrapper: wrap({ ...mockTransport, executeCell }),
    });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.run();
    });
    expect(ok).toBe(false);
    expect(executeCell).not.toHaveBeenCalled();
  });

  it("offers the runtime setup when the language is missing", async () => {
    const onSetUpRuntime = vi.fn();
    const transport: KernbookTransport = {
      ...mockTransport,
      executeCell: async () => {
        throw new RuntimeMissingError("python");
      },
    };
    const { result } = renderHook(() => useCellRun(options({ onSetUpRuntime })), { wrapper: wrap(transport) });
    await act(async () => {
      await result.current.run();
    });
    const error = result.current.errorBlock;
    expect(error?.title).toContain("Python");
    error?.setUp?.onClick();
    expect(onSetUpRuntime).toHaveBeenCalledWith("python");
  });

  it("registers its run with the host and unregisters on unmount", () => {
    const registerRun = vi.fn();
    const { unmount } = renderHook(() => useCellRun(options({ registerRun })), { wrapper: wrap(mockTransport) });
    expect(registerRun).toHaveBeenLastCalledWith("c1", expect.any(Function));
    unmount();
    expect(registerRun).toHaveBeenLastCalledWith("c1", null);
  });
});
