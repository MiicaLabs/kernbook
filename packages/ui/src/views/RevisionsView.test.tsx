// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { KernbookTransport, Revision } from "../ports";
import { RevisionsView } from "./RevisionsView";

afterEach(cleanup);

// The searchable list measures itself; jsdom has neither of these.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};
// The folding Git section animates its height.
Element.prototype.getAnimations ??= () => [];

const rev = (id: number, over: Partial<Revision> = {}): Revision => ({
  id,
  notebookPath: "/w/a.md",
  sha: `sha${id}`,
  title: null,
  change: JSON.stringify({ first: id === 1, cellsEdited: id === 1 ? 0 : 1 }),
  source: "save",
  parentId: id === 1 ? null : id - 1,
  gitCommitOid: null,
  createdAt: 1_700_000_000 + id * 60,
  bytes: 10,
  ...over,
});

const TEXTS: Record<number, string> = {
  1: "# Title\n\nprint(1)\n",
  2: "# Title\n\nprint(2)\n",
  3: "# Title\n\nprint(3)\nextra line\n",
};

function setup(props: Partial<Parameters<typeof RevisionsView>[0]> = {}, patch: Partial<KernbookTransport> = {}) {
  const onRestore = vi.fn(async () => {});
  const getRevision = vi.fn(async (_path: string, id: number) => ({ revision: rev(id), content: TEXTS[id] }));
  const transport: KernbookTransport = {
    ...mockTransport,
    listRevisions: async () => [rev(3, { gitCommitOid: "abcdef1234" }), rev(2, { title: "Before refactor" }), rev(1)],
    getRevision,
    ...patch,
  };
  render(
    <TransportProvider transport={transport}>
      <RevisionsView
        notebookPath="/w/a.md"
        unsaved={false}
        version={0}
        strategy="ff_only"
        onRestore={onRestore}
        onRenamed={() => {}}
        onGitChanged={() => {}}
        {...props}
      />
    </TransportProvider>,
  );
  return { onRestore, getRevision, transport };
}

describe("RevisionsView", () => {
  it("lists revisions with names, change summaries and the Git commit", async () => {
    setup();
    const list = await screen.findByTestId("revision-list");
    expect(within(list).getByText("Before refactor")).toBeTruthy();
    expect(within(list).getByText("Edited 1 cell", { selector: "span" })).toBeTruthy();
    expect(within(list).getByText("First version")).toBeTruthy();
    expect(within(list).getByTestId("revision-git-3").textContent).toContain("abcdef1");
    expect(within(screen.getByTestId("revision-item-3")).getByText("Current")).toBeTruthy();
  });

  it("shows the newest revision against the one it grew from", async () => {
    setup();
    const diff = await screen.findByTestId("revision-diff");
    expect(diff.textContent).toContain("print(3)");
    expect(diff.textContent).toContain("print(2)");
    expect(screen.getByTestId("revision-stats").textContent).toContain("+2");
  });

  it("switches between side by side and unified", async () => {
    const width = window.innerWidth;
    window.innerWidth = 1440;
    try {
      setup();
      expect((await screen.findByTestId("revision-diff")).dataset.mode).toBe("split");
      fireEvent.click(screen.getByTestId("diff-mode-unified"));
      await waitFor(() => expect(screen.getByTestId("revision-diff").dataset.mode).toBe("unified"));
    } finally {
      window.innerWidth = width;
    }
  });

  it("starts on the single-column diff in a narrow window", async () => {
    const width = window.innerWidth;
    window.innerWidth = 1024;
    try {
      setup();
      expect((await screen.findByTestId("revision-diff")).dataset.mode).toBe("unified");
    } finally {
      window.innerWidth = width;
    }
  });

  it("filters the list with the search box", async () => {
    setup();
    await screen.findByTestId("revision-list");
    fireEvent.change(screen.getByTestId("revision-search"), { target: { value: "refactor" } });
    expect(screen.queryByTestId("revision-item-1")).toBeNull();
    expect(screen.getByTestId("revision-item-2")).toBeTruthy();
    fireEvent.change(screen.getByTestId("revision-search"), { target: { value: "zzz" } });
    expect(screen.getByText("No revision matches.")).toBeTruthy();
  });

  it("opens on the revision it was asked to show", async () => {
    setup({ initialRevisionId: 1 });
    await waitFor(() => expect(screen.getByTestId("revision-title").textContent).toBe("First version"));
    // The first revision has nothing earlier to compare with.
    expect(screen.getByTestId("revision-base-picker").textContent).toContain("Nothing earlier");
  });

  it("compares with another revision picked from the searchable list", async () => {
    const { getRevision } = setup();
    await screen.findByTestId("revision-diff");
    fireEvent.click(screen.getByTestId("revision-base-picker"));
    fireEvent.click(await screen.findByTestId("revision-base-1"));
    await waitFor(() => expect(getRevision).toHaveBeenCalledWith("/w/a.md", 1));
    await waitFor(() => expect(screen.getByTestId("revision-diff").textContent).toContain("print(1)"));
  });

  it("restores straight away when nothing is unsaved", async () => {
    const { onRestore } = setup();
    fireEvent.click(await screen.findByTestId("revision-item-1"));
    fireEvent.click(screen.getByTestId("revision-use"));
    await waitFor(() => expect(onRestore).toHaveBeenCalledWith(1));
  });

  it("asks before replacing unsaved changes, and does nothing on cancel", async () => {
    const { onRestore } = setup({ unsaved: true });
    fireEvent.click(await screen.findByTestId("revision-item-1"));
    fireEvent.click(screen.getByTestId("revision-use"));
    expect(await screen.findByText("Replace your unsaved changes?")).toBeTruthy();
    expect(onRestore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Replace your unsaved changes?")).toBeNull());
    expect(onRestore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("revision-use"));
    fireEvent.click(await screen.findByTestId("revision-confirm-use"));
    await waitFor(() => expect(onRestore).toHaveBeenCalledWith(1));
  });

  it("disables Use for the revision the file already holds", async () => {
    setup();
    await screen.findByTestId("revision-diff");
    expect((screen.getByTestId("revision-use") as HTMLButtonElement).disabled).toBe(true);
  });

  it("renames a revision through the host", async () => {
    const renameRevision = vi.fn(async () => {});
    const onRenamed = vi.fn();
    setup({ onRenamed }, { renameRevision });
    await screen.findByTestId("revision-diff");
    fireEvent.click(screen.getByTestId("revision-rename"));
    fireEvent.change(screen.getByTestId("revision-rename-input"), { target: { value: "Release candidate" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(renameRevision).toHaveBeenCalledWith("/w/a.md", 3, "Release candidate"));
    expect(onRenamed).toHaveBeenCalled();
  });

  it("explains an empty history and a notebook without a file", async () => {
    setup({}, { listRevisions: async () => [] });
    expect(await screen.findByTestId("revisions-empty")).toBeTruthy();
    cleanup();
    setup({ notebookPath: null });
    expect((await screen.findByTestId("revisions-empty")).textContent).toContain("Open a saved notebook");
  });

  it("offers sync as plain Get updates and Publish buttons in the header, without the old Git panel", async () => {
    setup({}, { gitStatus: async () => ({ ...(await mockTransport.gitStatus()), is_repo: true, branch: "main", remote_url: "git@x:y.git" }) });
    expect(await screen.findByTestId("git-pull")).toBeTruthy();
    expect(screen.getByTestId("git-push")).toBeTruthy();
    expect(screen.queryByTestId("git-view")).toBeNull();
    expect(screen.queryByTestId("git-sync-panel")).toBeNull();
  });
});
