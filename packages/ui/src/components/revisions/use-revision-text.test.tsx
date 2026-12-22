// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { mockTransport, TransportProvider } from "../../context/transport-context";
import type { KernbookTransport, RevisionDetail } from "../../ports";
import { useRevisionText } from "./use-revision-text";

const wrap = (transport: KernbookTransport) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <TransportProvider transport={transport}>{children}</TransportProvider>;
  };

const detail = (content: string) => ({ content }) as unknown as RevisionDetail;

describe("useRevisionText", () => {
  it("fetches each revision once and serves the rest from its cache", async () => {
    const calls: number[] = [];
    const transport = {
      ...mockTransport,
      getRevision: async (_path: string, id: number) => (calls.push(id), detail(`text ${id}`)),
    };
    const { result, rerender } = renderHook(({ ids }) => useRevisionText("/n.md", ids, 0), {
      wrapper: wrap(transport),
      initialProps: { ids: [2, 1] as (number | undefined)[] },
    });
    await waitFor(() => expect(result.current.texts).toEqual({ 2: "text 2", 1: "text 1" }));
    rerender({ ids: [3, 2] });
    await waitFor(() => expect(result.current.texts).toEqual({ 3: "text 3", 2: "text 2" }));
    expect(calls.sort()).toEqual([1, 2, 3]);
    expect(result.current.failed).toBe(false);
  });

  it("skips missing ids, reads nothing without a path, and reports a failed read", async () => {
    let calls = 0;
    const transport = {
      ...mockTransport,
      getRevision: async () => {
        calls++;
        throw new Error("gone");
      },
    };
    const { result, rerender } = renderHook(({ path }) => useRevisionText(path, [undefined, 4], 0), {
      wrapper: wrap(transport),
      initialProps: { path: null as string | null },
    });
    expect(calls).toBe(0);
    rerender({ path: "/n.md" });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(calls).toBe(1);
  });
});
