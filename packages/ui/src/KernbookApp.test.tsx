// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mockTransport } from "./context/transport-context";
import { KernbookApp } from "./KernbookApp";
import type { KernbookTransport } from "./ports";

afterEach(cleanup);

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

const withWorkspace = (workspace_dir: string): KernbookTransport => ({
  ...mockTransport,
  getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir }),
});

describe("shell without a workspace", () => {
  it("hides the file list and the status bar but keeps the navigation", async () => {
    render(<KernbookApp transport={withWorkspace("")} />);
    await waitFor(() => expect(screen.queryByRole("navigation", { name: "Workspace files" })).toBeNull());
    expect(screen.queryByText("No active kernel")).toBeNull();
    expect(screen.getByRole("button", { name: /Doctor/ })).toBeTruthy();
  });

  it("shows the file list and the status bar once a folder is open", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    await screen.findByRole("navigation", { name: "Workspace files" });
    expect(screen.getByTestId("status-bar").textContent).toContain("Release notes");
  });

  it("shows the Open notebook block only while a notebook is open", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    await screen.findByRole("navigation", { name: "Workspace files" });
    expect(screen.queryByRole("heading", { name: "Open notebook" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Files" })).toBeNull();
  });

  it("keeps the Open notebook block for a notebook that is also in the tree", async () => {
    const base = withWorkspace("/w");
    render(
      <KernbookApp
        transport={{
          ...base,
          restoreSession: async () => ({
            path: "/w/a.md",
            default_kernel: "python3",
            crates: [],
            cached_outputs: [],
            cells: [{ kind: "code" as const, id: "c1", language: "python", source: "1", execution_count: null }],
          }),
          listWorkspaceFiles: async () => [{ name: "a.md", path: "/w/a.md", kind: "md" }],
        }}
      />,
    );
    await screen.findByRole("heading", { name: "Open notebook" });
  });
});

describe("a new notebook", () => {
  it("shows the folder that is restricted", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    expect((await screen.findByRole("region", { name: "Restricted Mode" })).textContent).toContain(
      "/Users/demo/notebooks is not trusted",
    );
  });
});

describe("scroll position", () => {
  it("gives the notebook back its offset after another page, and opens other pages at the top", async () => {
    const notebook = {
      path: "/w/a.md",
      default_kernel: "python3",
      crates: [],
      cached_outputs: [],
      cells: [{ kind: "code" as const, id: "c1", language: "python", source: "1", execution_count: null }],
    };
    const { container } = render(
      <KernbookApp transport={{ ...withWorkspace("/w"), restoreSession: async () => notebook }} />,
    );
    await screen.findByRole("button", { name: /^Doctor/ });
    await waitFor(() => expect(container.querySelector("main [data-cell-id]")).toBeTruthy());

    // jsdom does no layout, so the scroll container gets a plain backing value.
    const main = container.querySelector("main") as HTMLElement;
    let top = 0;
    Object.defineProperty(main, "scrollTop", { get: () => top, set: (v: number) => void (top = v), configurable: true });

    top = 240;
    fireEvent.scroll(main);
    fireEvent.click(screen.getByRole("button", { name: /^Doctor/ }));
    await screen.findByRole("heading", { level: 1, name: "Environment Doctor" });
    expect(top).toBe(0);

    fireEvent.click(screen.getAllByText("a.md")[0]);
    await waitFor(() => expect(top).toBe(240));
  });
});

describe("auto-save", () => {
  const notebook = {
    path: "/w/a.md",
    default_kernel: "python3",
    crates: [],
    cached_outputs: [],
    cells: [{ kind: "code" as const, id: "c1", language: "python", source: "1", execution_count: null }],
  };
  const open = async (trusted: boolean) => {
    const saveNotebook = vi.fn(async () => {});
    const base = withWorkspace("/w");
    render(
      <KernbookApp
        transport={{
          ...base,
          restoreSession: async () => notebook,
          getRuntimeStatus: async () => ({ ...(await base.getRuntimeStatus()), trusted }),
          listWorkspaceFiles: async () => [{ name: "a.md", path: "/w/a.md", kind: "md" }],
          saveNotebook,
        }}
      />,
    );
    // An edit: a new cell after the first one.
    fireEvent.click((await screen.findAllByRole("button", { name: "+ Code" }))[0]);
    return saveNotebook;
  };

  it("writes the notebook once the edits pause in a trusted workspace", async () => {
    const saveNotebook = await open(true);
    expect(saveNotebook).not.toHaveBeenCalled();
    await screen.findByText("Unsaved");
    await waitFor(() => expect(saveNotebook).toHaveBeenCalledTimes(1), { timeout: 4000 });
    await waitFor(() => expect(screen.queryByText("Unsaved")).toBeNull());
  });

  it("leaves the notebook unsaved in a restricted workspace", async () => {
    const saveNotebook = await open(false);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(saveNotebook).not.toHaveBeenCalled();
  });
});
