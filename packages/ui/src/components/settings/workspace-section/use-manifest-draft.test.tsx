// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { mockTransport, TransportProvider } from "../../../context/transport-context";
import { emptyManifest } from "../../../lib/manifest-filter";
import type { KernbookTransport, WorkspaceManifest } from "../../../ports";
import { ignoreLines, useManifestDraft } from "./use-manifest-draft";

const wrap = (transport: KernbookTransport) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <TransportProvider transport={transport}>{children}</TransportProvider>;
  };

describe("useManifestDraft", () => {
  it("splits the ignore list into trimmed, non-blank lines", () => {
    expect(ignoreLines(" target \n\n  node_modules\n")).toEqual(["target", "node_modules"]);
  });

  it("reads nothing without a workspace", async () => {
    let reads = 0;
    const transport = { ...mockTransport, readWorkspaceManifest: async () => (reads++, null) };
    const { result } = renderHook(() => useManifestDraft(null), { wrapper: wrap(transport) });
    expect(result.current.loaded).toBe(false);
    expect(reads).toBe(0);
  });

  it("loads the manifest, edits the draft and saves the typed ignore list", async () => {
    const manifest = { ...emptyManifest(), workspace: { ...emptyManifest().workspace, ignore_paths: ["a", "b"] } };
    const written: WorkspaceManifest[] = [];
    const transport: KernbookTransport = {
      ...mockTransport,
      readWorkspaceManifest: async () => ({ manifest, diagnostics: [] }),
      writeWorkspaceManifest: async (m) => (written.push(m), { ok: true, diagnostics: [] }),
    };
    const { result } = renderHook(() => useManifestDraft("/w"), { wrapper: wrap(transport) });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.ignoreText).toBe("a\nb");

    act(() => {
      result.current.edit({ name: "Lab" });
      result.current.setIgnoreText("x\n\n y ");
    });
    await act(async () => {
      await result.current.save();
    });
    expect(written).toHaveLength(1);
    expect(written[0].workspace.name).toBe("Lab");
    expect(written[0].workspace.ignore_paths).toEqual(["x", "y"]);
    expect(result.current.saving).toBe(false);
  });
});
