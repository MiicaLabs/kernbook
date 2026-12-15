// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KernbookApp } from "./KernbookApp";
import { mockTransport } from "./context/transport-context";
import type { KernbookTransport } from "./ports";

const withWorkspace = (dir: string): KernbookTransport => ({
  ...mockTransport,
  getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir: dir }),
});

describe("the sidebar header", () => {
  it("has a New notebook button and exactly two icon buttons, with no title label", async () => {
    render(<KernbookApp transport={withWorkspace("/Users/demo/notebooks")} />);
    const create = await screen.findByTestId("sidebar-new-notebook");
    const header = create.parentElement as HTMLElement;
    expect(create.textContent).toContain("New notebook");
    await waitFor(() => expect(within(header).getAllByRole("button")).toHaveLength(3));
    expect(screen.getByTestId("sidebar-open-notebook")).toBeTruthy();
    expect(screen.getByTestId("sidebar-open-folder")).toBeTruthy();
    expect(within(header).queryByText("Kernbook")).toBeNull();
  });
});
