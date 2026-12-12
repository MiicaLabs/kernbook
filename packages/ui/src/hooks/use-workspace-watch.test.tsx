// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KernbookTransport } from "../ports";
import { useWorkspaceWatch } from "./use-workspace-watch";

afterEach(cleanup);

describe("useWorkspaceWatch", () => {
  it("refreshes on a disk event and on window focus, and unsubscribes on unmount", () => {
    let emit = () => {};
    const unsubscribe = vi.fn();
    const transport = {
      onWorkspaceFilesChanged: (cb: () => void) => {
        emit = cb;
        return unsubscribe;
      },
    } as unknown as KernbookTransport;
    const refresh = vi.fn();

    const { unmount } = renderHook(() => useWorkspaceWatch(transport, refresh));
    emit();
    window.dispatchEvent(new Event("focus"));
    expect(refresh).toHaveBeenCalledTimes(2);

    unmount();
    window.dispatchEvent(new Event("focus"));
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
