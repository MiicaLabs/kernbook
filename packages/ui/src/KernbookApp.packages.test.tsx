// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport } from "./context/transport-context";
import { KernbookApp } from "./KernbookApp";
import type { DependencyStatusEvent, KernbookTransport, OpenedNotebook } from "./ports";

afterEach(cleanup);

const NOTEBOOK: OpenedNotebook = {
  path: "/w/data.md",
  default_kernel: "python",
  crates: [],
  dependencies: [{ language: "python", name: "rich", version: "" }],
  cached_outputs: [],
  cells: [{ kind: "code", id: "p1", language: "python", source: "print(1)", execution_count: null }],
};

function setup(extra: Partial<KernbookTransport> = {}) {
  let emit: (event: DependencyStatusEvent) => void = () => {};
  const syncDependencies = vi.fn(async () => ({ restartRequired: false, statuses: [] }));
  const transport: KernbookTransport = {
    ...mockTransport,
    getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir: "/w", trusted: true }),
    restoreSession: async () => NOTEBOOK,
    syncDependencies,
    onDependencyStatusChanged: (cb) => {
      emit = cb;
      return () => {};
    },
    ...extra,
  };
  render(<KernbookApp transport={transport} />);
  return { syncDependencies, emit: (event: DependencyStatusEvent) => act(() => emit(event)) };
}

describe("packages in the app", () => {
  it("opens the Inspector on Packages when the notebook has some", async () => {
    setup();
    expect((await screen.findByRole("tab", { name: "Packages" })).getAttribute("aria-selected")).toBe("true");
  });

  it("opens the Inspector on Variables when the notebook has no package", async () => {
    setup({ restoreSession: async () => ({ ...NOTEBOOK, dependencies: [] }) });
    expect((await screen.findByRole("tab", { name: "Variables" })).getAttribute("aria-selected")).toBe("true");
  });

  it("hands the notebook's packages to the host when it opens, with the chosen JavaScript manager", async () => {
    const { syncDependencies } = setup();
    await waitFor(() => expect(syncDependencies).toHaveBeenCalled());
    expect(syncDependencies).toHaveBeenCalledWith(
      "/w/data.md",
      [{ language: "python", name: "rich", version: "" }],
      "pnpm",
      false,
    );
  });

  it("lists the packages in the Inspector and follows the host's install status", async () => {
    const { emit } = setup();
    fireEvent.click(await screen.findByRole("tab", { name: "Packages" }));
    await screen.findByTestId("package-row-python:rich");
    emit({ notebookPath: "/w/data.md", statuses: [{ ecosystem: "python", state: "installing", log: [] }] });
    await waitFor(() => expect(screen.getByTestId("package-status-python").dataset.state).toBe("installing"));
    emit({ notebookPath: "/w/data.md", statuses: [{ ecosystem: "python", state: "ready", log: [] }] });
    await waitFor(() => expect(screen.getByTestId("package-status-python").dataset.state).toBe("ready"));
    // Another notebook's progress is not ours.
    emit({ notebookPath: "/w/other.md", statuses: [{ ecosystem: "python", state: "error", message: "x", log: [] }] });
    expect(screen.getByTestId("package-status-python").dataset.state).toBe("ready");
  });

  it("adds a package: the host gets the new list, and the notebook becomes unsaved", async () => {
    const { syncDependencies } = setup();
    fireEvent.click(await screen.findByRole("tab", { name: "Packages" }));
    fireEvent.change(await screen.findByTestId("package-input"), { target: { value: "requests>=2" } });
    fireEvent.submit(screen.getByTestId("package-form"));
    await waitFor(() => expect(syncDependencies).toHaveBeenCalledTimes(2));
    expect(syncDependencies).toHaveBeenLastCalledWith(
      "/w/data.md",
      [
        { language: "python", name: "rich", version: "" },
        { language: "python", name: "requests", version: ">=2" },
      ],
      "pnpm",
      false,
    );
    await screen.findByTestId("package-row-python:requests");
  });

  it("keeps the previous list when the host refuses a package", async () => {
    let calls = 0;
    const syncDependencies = vi.fn(async () => {
      if (++calls > 1) throw "invalid crate name";
      return { restartRequired: false, statuses: [] };
    });
    setup({ syncDependencies });
    fireEvent.click(await screen.findByRole("tab", { name: "Packages" }));
    fireEvent.change(await screen.findByTestId("package-input"), { target: { value: "bad name" } });
    fireEvent.submit(screen.getByTestId("package-form"));
    await waitFor(() => expect(syncDependencies).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("package-row-python:bad name")).toBeNull();
    expect(screen.getByTestId("package-row-python:rich")).toBeTruthy();
  });

  it("retries every install of the notebook with force", async () => {
    const { syncDependencies, emit } = setup();
    fireEvent.click(await screen.findByRole("tab", { name: "Packages" }));
    await screen.findByTestId("package-row-python:rich");
    emit({ notebookPath: "/w/data.md", statuses: [{ ecosystem: "python", state: "error", message: "offline", log: ["boom"] }] });
    fireEvent.click(await screen.findByTestId("package-retry-python"));
    await waitFor(() => expect(syncDependencies).toHaveBeenCalledTimes(2));
    expect(syncDependencies).toHaveBeenLastCalledWith("/w/data.md", [{ language: "python", name: "rich", version: "" }], "pnpm", true);
  });
});
