// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { KernbookApp } from "./KernbookApp";
import { mockTransport } from "./context/transport-context";
import type { KernbookTransport } from "./ports";

afterEach(cleanup);

const withWorkspace = (dir: string): KernbookTransport => ({
  ...mockTransport,
  getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir: dir }),
});

describe("the sidebar header", () => {
  it("has one New notebook button and two icon-only open buttons", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    const create = await screen.findByTestId("sidebar-new-notebook");
    expect(create.textContent).toContain("New notebook");
    expect(screen.queryByTestId("sidebar-new-menu")).toBeNull();
    expect(screen.getByTestId("sidebar-open-folder").getAttribute("aria-label")).toBe("Open folder");
    expect(screen.getByTestId("sidebar-open-notebook").getAttribute("aria-label")).toBe("Open file");
    const files = await screen.findByTestId("workspace-tree-panel");
    expect(within(files).queryByRole("button", { name: /^New (notebook|folder)$/ })).toBeNull();
  });

  it("names the notebook in the Files tree when a folder is open", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    fireEvent.click(await screen.findByTestId("sidebar-new-notebook"));
    expect(await screen.findByTestId("tree-new-notebook-input")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Draft notebook" })).toBeNull();
  });

  it("creates a draft when no folder is open", async () => {
    render(<KernbookApp transport={withWorkspace("")} />);
    fireEvent.click(await screen.findByRole("button", { name: "New notebook" }));
    const notice = await screen.findByRole("region", { name: "Draft notebook" });
    expect(notice.textContent).toContain("/Users/demo/Documents/Kernbook");
    await waitFor(() => expect(screen.queryByTestId("sidebar-new-menu")).toBeNull());
  });
});

describe("the Back button", () => {
  it("returns through the pages visited, then disables itself", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    const back = (await screen.findByTestId("nav-back")) as HTMLButtonElement;
    expect(back.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Runtimes/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Doctor/ }));
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Environment Doctor");
    fireEvent.click(back);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Runtimes");
    fireEvent.click(back);
    await waitFor(() => expect(back.disabled).toBe(true));
  });
});
