// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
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
    expect(screen.getByText(/No active kernel|Kernel:/)).toBeTruthy();
  });
});

describe("a new notebook", () => {
  it("shows where Save will put it, and the folder that is restricted", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    expect((await screen.findByRole("region", { name: "Restricted Mode" })).textContent).toContain(
      "/Users/demo/notebooks is not trusted",
    );
    fireEvent.click(await screen.findByTestId("sidebar-new-menu"));
    fireEvent.click(await screen.findByTestId("sidebar-menu-new-scratch"));
    const notice = await screen.findByRole("region", { name: "Draft notebook" });
    expect(notice.textContent).toContain("/Users/demo/Documents/Kernbook");
  });
});
