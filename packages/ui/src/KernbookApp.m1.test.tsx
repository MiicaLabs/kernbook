// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockTransport } from "./context/transport-context";
import { KernbookApp } from "./KernbookApp";
import { layoutStore } from "./lib/layout-store";
import { themeStore } from "./lib/theme-store";
import type { KernbookTransport, OpenedNotebook } from "./ports";

const NOTEBOOK: OpenedNotebook = {
  path: "/w/mixed.md",
  default_kernel: "rust",
  crates: [],
  cached_outputs: [],
  cells: [
    { kind: "code", id: "r1", language: "rust", source: "1 + 1", execution_count: null },
    { kind: "code", id: "p1", language: "python", source: "1 + 1", execution_count: null },
  ],
};

const withNotebook = (extra: Partial<KernbookTransport> = {}): KernbookTransport => ({
  ...mockTransport,
  getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir: "/w" }),
  restoreSession: async () => NOTEBOOK,
  ...extra,
});

const setViewport = (width: number) => {
  window.innerWidth = width;
  act(() => void window.dispatchEvent(new Event("resize")));
};

beforeEach(() => {
  layoutStore.reset("left");
  layoutStore.reset("right");
  themeStore.set("system");
  setViewport(1280);
});
afterEach(cleanup);

const valueNow = (id: string) => Number(screen.getByTestId(id).getAttribute("aria-valuenow"));

describe("resizable sidebars", () => {
  it("steps 16 px per key, stops 420 px short of the window, and resets on double click", async () => {
    render(<KernbookApp transport={withNotebook()} />);
    const left = await screen.findByTestId("resize-handle-left");
    expect(valueNow("resize-handle-left")).toBe(230);
    expect(valueNow("resize-handle-right")).toBe(270);

    fireEvent.keyDown(left, { key: "ArrowRight" });
    expect(valueNow("resize-handle-left")).toBe(246);
    expect(screen.getByTestId("sidebar-left").style.width).toBe("246px");

    setViewport(900);
    // 900 - 420 - the 180 px the open inspector keeps.
    for (let i = 0; i < 20; i++) fireEvent.keyDown(left, { key: "ArrowRight" });
    expect(valueNow("resize-handle-left")).toBe(300);

    fireEvent.doubleClick(left);
    expect(valueNow("resize-handle-left")).toBe(230);
  });

  it("narrows the sidebars when the window shrinks, and gives the width back when it grows", async () => {
    render(<KernbookApp transport={withNotebook()} />);
    await screen.findByTestId("resize-handle-left");
    setViewport(800);
    const widths = () => [valueNow("resize-handle-left"), valueNow("resize-handle-right")];
    expect(widths()).toEqual([200, 180]);
    expect(800 - widths()[0] - widths()[1]).toBeGreaterThanOrEqual(420);
    setViewport(1280);
    expect(widths()).toEqual([230, 270]);
  });

  it("remembers the width for the next launch", async () => {
    render(<KernbookApp transport={withNotebook()} />);
    fireEvent.keyDown(await screen.findByTestId("resize-handle-right"), { key: "ArrowLeft" });
    expect(valueNow("resize-handle-right")).toBe(286);
    expect(JSON.parse(localStorage.getItem("kernbook-layout") ?? "{}").right).toBe(286);
  });
});

describe("pre-warm at launch", () => {
  it("asks the host 1.5 s after the UI is up, with the languages of the open notebook", async () => {
    const triggerPostPaintPrewarm = vi.fn().mockResolvedValue(undefined);
    render(<KernbookApp transport={withNotebook({ triggerPostPaintPrewarm })} />);
    await screen.findByTestId("sidebar-left");
    expect(triggerPostPaintPrewarm).not.toHaveBeenCalled();
    await waitFor(() => expect(triggerPostPaintPrewarm).toHaveBeenCalledOnce(), { timeout: 3000 });
    expect(triggerPostPaintPrewarm).toHaveBeenCalledWith(["rust", "python"]);
  });
});

describe("theme", () => {
  it("tells the host the mode, including system, and follows the header toggle", async () => {
    const setWindowTheme = vi.fn().mockResolvedValue(undefined);
    render(<KernbookApp transport={withNotebook({ setWindowTheme })} />);
    await screen.findByTestId("sidebar-left");
    await waitFor(() => expect(setWindowTheme).toHaveBeenCalledWith("system"));

    fireEvent.click(screen.getByRole("button", { name: "Toggle Light and Dark mode" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    await waitFor(() => expect(setWindowTheme).toHaveBeenLastCalledWith("dark"));

    fireEvent.click(screen.getByRole("button", { name: "Toggle Light and Dark mode" }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    await waitFor(() => expect(setWindowTheme).toHaveBeenLastCalledWith("light"));
  });

  it("keeps the dark preference saved before System existed", async () => {
    localStorage.removeItem("kernbook-theme");
    render(
      <KernbookApp
        transport={withNotebook({ getUserPreferences: async () => null, getPreferences: async () => ({ dark: true, reduceMotion: false, fullWidth: false, showCounters: true }) })}
      />,
    );
    await waitFor(() => expect(themeStore.mode()).toBe("dark"));
  });
});

describe("Rust cache in the Inspector", () => {
  it("follows the focused cell, and is gone once cleared", async () => {
    let bytes = 8 * 1024 ** 2;
    const clearRustCache = vi.fn(async () => {
      const freed = bytes;
      bytes = 0;
      return freed;
    });
    const transport = withNotebook({
      getRustCacheStatus: async () => ({ bytes, exists: bytes > 0 }),
      clearRustCache,
    });
    const { container } = render(<KernbookApp transport={transport} />);
    await screen.findByTestId("sidebar-right");
    const [rustCell, pythonCell] = Array.from(container.querySelectorAll("article")) as HTMLElement[];
    // The first code cell is the Rust one, so it counts as active before any focus.
    await screen.findByTestId("rust-cache-section");

    fireEvent.click(pythonCell);
    expect(screen.queryByTestId("rust-cache-section")).toBeNull();

    fireEvent.click(rustCell);
    const section = await screen.findByTestId("rust-cache-section");
    expect(within(section).getByText(/Shared EvCxR cache • 8 MB/)).toBeTruthy();

    fireEvent.click(pythonCell);
    expect(screen.queryByTestId("rust-cache-section")).toBeNull();

    fireEvent.click(rustCell);
    fireEvent.click(await screen.findByTestId("rust-cache-clear"));
    await waitFor(() => expect(screen.queryByTestId("rust-cache-section")).toBeNull());
    expect(clearRustCache).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toContain("0 B");
  });

  it("treats the first code cell as active before any focus", async () => {
    const rustOnly: OpenedNotebook = { ...NOTEBOOK, cells: [NOTEBOOK.cells[0]] };
    const cache = (bytes: number) => ({ getRustCacheStatus: async () => ({ bytes, exists: bytes > 0 }) });
    render(<KernbookApp transport={withNotebook({ restoreSession: async () => rustOnly, ...cache(2048) })} />);
    expect(await screen.findByTestId("rust-cache-section")).toBeTruthy();
    cleanup();

    render(<KernbookApp transport={withNotebook({ restoreSession: async () => rustOnly, ...cache(0) })} />);
    await screen.findByTestId("sidebar-right");
    expect(screen.queryByTestId("rust-cache-section")).toBeNull();
    cleanup();

    // A notebook that opens on Python does not get the Rust section.
    const pythonFirst: OpenedNotebook = { ...NOTEBOOK, cells: [NOTEBOOK.cells[1], NOTEBOOK.cells[0]] };
    render(<KernbookApp transport={withNotebook({ restoreSession: async () => pythonFirst, ...cache(2048) })} />);
    await screen.findByTestId("sidebar-right");
    expect(screen.queryByTestId("rust-cache-section")).toBeNull();
  });

  it("never shows for an empty cache", async () => {
    const { container } = render(<KernbookApp transport={withNotebook()} />);
    await screen.findByTestId("sidebar-right");
    fireEvent.click(container.querySelector("article") as HTMLElement);
    await waitFor(() => expect(screen.getByRole("tab", { name: "Variables" })).toBeTruthy());
    expect(screen.queryByTestId("rust-cache-section")).toBeNull();
  });
});
