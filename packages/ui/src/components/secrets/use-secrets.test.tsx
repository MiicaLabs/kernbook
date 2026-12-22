// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../../context/transport-context";
import type { KernbookTransport, SecretMeta, SecretScope } from "../../ports";
import { REVEAL_MS } from "./secrets";
import { useSecrets } from "./use-secrets";

const wrap = (transport: KernbookTransport) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <TransportProvider transport={transport}>{children}</TransportProvider>;
  };

const secret = (scope: SecretScope, key: string): SecretMeta => ({ scope, key, masked_hint: "••••", last_used: null });

function fakeStore() {
  let list = [secret("Global", "G"), secret("Workspace", "W")];
  const transport = {
    ...mockTransport,
    listSecrets: async () => list,
    saveSecret: async (scope: SecretScope, key: string) => {
      const added = secret(scope, key);
      list = [...list, added];
      return added;
    },
    revealSecret: async (_scope: SecretScope, key: string) => `value of ${key}`,
    deleteSecret: async (scope: SecretScope, key: string) => {
      list = list.filter((s) => !(s.scope === scope && s.key === key));
    },
  };
  return transport;
}

describe("useSecrets", () => {
  afterEach(() => vi.useRealTimers());

  it("starts on the folder's scope, or Global without a folder", async () => {
    const transport = fakeStore();
    const { result, rerender } = renderHook(({ ws }) => useSecrets(ws, () => {}), {
      wrapper: wrap(transport),
      initialProps: { ws: "/w" },
    });
    await waitFor(() => expect(result.current.visible.map((s) => s.key)).toEqual(["W"]));
    rerender({ ws: "" });
    await waitFor(() => expect(result.current.scopeFilter).toBe("Global"));
    expect(result.current.visible.map((s) => s.key)).toEqual(["G"]);
  });

  it("stores and deletes in the current scope, reporting each change", async () => {
    const changed = vi.fn();
    const stored = vi.fn();
    const { result } = renderHook(() => useSecrets("", changed), { wrapper: wrap(fakeStore()) });
    await waitFor(() => expect(result.current.visible).toHaveLength(1));
    await act(() => result.current.create("NEW", "v", stored));
    expect(stored).toHaveBeenCalledOnce();
    expect(result.current.visible.map((s) => s.key)).toEqual(["G", "NEW"]);
    await act(() => result.current.remove(result.current.visible[0]));
    expect(result.current.visible.map((s) => s.key)).toEqual(["NEW"]);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("reveals a value, hides it on a second toggle, and hides it again on its own", async () => {
    const { result } = renderHook(() => useSecrets("", () => {}), { wrapper: wrap(fakeStore()) });
    await waitFor(() => expect(result.current.visible).toHaveLength(1));
    const g = result.current.visible[0];
    await act(() => result.current.toggleReveal(g));
    expect(result.current.revealed).toEqual({ "Global/G": "value of G" });
    await act(() => result.current.toggleReveal(g));
    expect(result.current.revealed).toEqual({});

    vi.useFakeTimers();
    await act(() => result.current.toggleReveal(g));
    expect(result.current.revealed["Global/G"]).toBe("value of G");
    act(() => vi.advanceTimersByTime(REVEAL_MS));
    expect(result.current.revealed).toEqual({});
  });
});
