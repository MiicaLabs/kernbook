// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { KernbookTransport, VariableInfo } from "../ports";
import { useUpdateCheck } from "./use-update-check";
import { useVariables } from "./use-variables";

const wrap = (transport: KernbookTransport) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <TransportProvider transport={transport}>{children}</TransportProvider>;
  };

const variable = (name: string) => ({ name }) as unknown as VariableInfo;

describe("useVariables", () => {
  it("reads nothing in Restricted Mode", async () => {
    let calls = 0;
    const transport = { ...mockTransport, listVariables: async () => (calls++, [variable("x")]) };
    const { result } = renderHook(() => useVariables(false, "/w"), { wrapper: wrap(transport) });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.variables).toEqual([]);
    expect(calls).toBe(0);
  });

  it("keeps the latest answer when two requests overlap, and clear drops the one in flight", async () => {
    const pending: ((v: VariableInfo[]) => void)[] = [];
    const transport = { ...mockTransport, listVariables: () => new Promise<VariableInfo[]>((r) => pending.push(r)) };
    const { result } = renderHook(() => useVariables(true, "/w"), { wrapper: wrap(transport) });
    await waitFor(() => expect(pending).toHaveLength(1));
    act(() => void result.current.refresh());
    await act(async () => {
      pending[1]([variable("new")]);
      pending[0]([variable("old")]);
    });
    expect(result.current.variables).toEqual([variable("new")]);

    act(() => void result.current.refresh());
    act(() => result.current.clear());
    await act(async () => pending[2]([variable("late")]));
    expect(result.current.variables).toEqual([]);
    expect(result.current.loading).toBe(false);
  });
});

describe("useUpdateCheck", () => {
  it("asks only when enabled, stays silent on failure, and remembers a dismissed version", async () => {
    let calls = 0;
    const transport = {
      ...mockTransport,
      checkForUpdates: async () => {
        calls++;
        throw new Error("offline");
      },
    };
    const { result, rerender } = renderHook(({ on }) => useUpdateCheck(on), {
      wrapper: wrap(transport),
      initialProps: { on: false },
    });
    expect(calls).toBe(0);
    rerender({ on: true });
    await waitFor(() => expect(calls).toBe(1));
    expect(result.current.update).toBeNull();
    act(() => result.current.dismiss("1.2.0"));
    expect(result.current.dismissed).toBe("1.2.0");
  });
});
