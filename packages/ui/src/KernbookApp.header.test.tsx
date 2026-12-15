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

const openMenu = async () => {
  const trigger = await screen.findByTestId("sidebar-new-menu");
  fireEvent.click(trigger);
};

describe("the sidebar header", () => {
  it("has a split New notebook button and two labeled open buttons", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    const create = await screen.findByTestId("sidebar-new-notebook");
    expect(create.textContent).toContain("New notebook");
    expect(await screen.findByTestId("sidebar-new-menu")).toBeTruthy();
    expect(screen.getByTestId("sidebar-open-folder").textContent).toBe("Open folder");
    expect(screen.getByTestId("sidebar-open-notebook").textContent).toBe("Open file");
    const files = await screen.findByTestId("workspace-tree-panel");
    expect(within(files).queryByRole("button", { name: /^New (notebook|folder)$/ })).toBeNull();
  });

  it("names the notebook in the Files tree when a folder is open", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    fireEvent.click(await screen.findByTestId("sidebar-new-notebook"));
    expect(await screen.findByTestId("tree-new-notebook-input")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Draft notebook" })).toBeNull();
  });

  it("creates a folder from the menu", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    await openMenu();
    fireEvent.click(await screen.findByTestId("sidebar-menu-new-folder"));
    expect(await screen.findByTestId("tree-new-folder-input")).toBeTruthy();
  });

  it("creates a scratch draft from the menu", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    await openMenu();
    fireEvent.click(await screen.findByTestId("sidebar-menu-new-scratch"));
    expect(await screen.findByRole("region", { name: "Draft notebook" })).toBeTruthy();
    expect(screen.queryByTestId("tree-new-notebook-input")).toBeNull();
  });

  it("creates a draft when no folder is open", async () => {
    render(<KernbookApp transport={withWorkspace("")} />);
    fireEvent.click(await screen.findByRole("button", { name: "New notebook" }));
    expect(await screen.findByRole("region", { name: "Draft notebook" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("sidebar-new-menu")).toBeNull());
  });
});
