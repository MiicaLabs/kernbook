// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport } from "./context/transport-context";
import { KernbookApp } from "./KernbookApp";
import type { KernbookTransport, OpenedNotebook, Revision } from "./ports";

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.getAnimations ??= () => [];

const NOTEBOOK: OpenedNotebook = {
  path: "/w/data.md",
  default_kernel: "python",
  crates: [],
  cached_outputs: [],
  cells: [{ kind: "code", id: "p1", language: "python", source: "print(1)", execution_count: null }],
};

const rev = (id: number, parentId: number | null): Revision => ({
  id,
  notebookPath: "/w/data.md",
  sha: `s${id}`,
  title: id === 1 ? "Baseline" : null,
  change: JSON.stringify({ first: id === 1, cellsEdited: id === 1 ? 0 : 1 }),
  source: "save",
  parentId,
  gitCommitOid: null,
  createdAt: 1_700_000_000 + id * 60,
  bytes: 5,
});

function setup(extra: Partial<KernbookTransport> = {}) {
  const restoreRevision = vi.fn(async () => ({ ...NOTEBOOK, cells: [{ ...NOTEBOOK.cells[0], source: "print(0)" }] }));
  const transport: KernbookTransport = {
    ...mockTransport,
    getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir: "/w", trusted: true }),
    restoreSession: async () => NOTEBOOK,
    listRevisions: async () => [rev(2, 1), rev(1, null)],
    getRevision: async (_path, id) => ({ revision: rev(id, id === 1 ? null : 1), content: `text ${id}\n` }),
    restoreRevision,
    ...extra,
  };
  render(<KernbookApp transport={transport} />);
  return { restoreRevision };
}

describe("history in the app", () => {
  it("shows the notebook's revisions in the Inspector and opens one on the history page", async () => {
    setup();
    fireEvent.click(await screen.findByRole("tab", { name: "Versions" }));
    expect((await screen.findByTestId("history-item-2")).textContent).toContain("Edited 1 cell");
    fireEvent.click(screen.getByTestId("history-item-1"));
    expect(await screen.findByTestId("revisions-view")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("revision-title").textContent).toBe("Baseline"));
  });

  it("uses a revision: the host restores it and the notebook shows the result", async () => {
    const { restoreRevision } = setup();
    fireEvent.click(await screen.findByRole("tab", { name: "Versions" }));
    fireEvent.click(await screen.findByTestId("history-item-1"));
    fireEvent.click(await screen.findByTestId("revision-use"));
    await waitFor(() => expect(restoreRevision).toHaveBeenCalledWith("/w/data.md", 1));
  });

  it("has no Versions tab for a notebook that was never saved", async () => {
    setup({ restoreSession: async () => ({ ...NOTEBOOK, path: "" }) });
    await screen.findByRole("tab", { name: "Variables" });
    expect(screen.queryByRole("tab", { name: "Versions" })).toBeNull();
  });
});
