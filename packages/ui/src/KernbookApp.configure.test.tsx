// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mockTransport, resetMockSetup } from "./context/transport-context";
import { KernbookApp } from "./KernbookApp";
import type { KernbookTransport } from "./ports";

afterEach(cleanup);
beforeEach(resetMockSetup);

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView = () => {};
});

const openDoctor = async () => {
  render(<KernbookApp transport={mockTransport} />);
  fireEvent.click(await screen.findByRole("button", { name: /Doctor/ }));
};

describe("Configure in Environment Doctor", () => {
  it("shows a real percentage during the download, then cancels from the row's drawer", async () => {
    await openDoctor();
    fireEvent.click(await screen.findByRole("button", { name: "Configure Python kernel" }));
    const drawer = await screen.findByRole("group", { name: "Setup progress" });
    expect(within(drawer.parentElement as HTMLElement).getByText("Python kernel")).toBeTruthy();
    await within(drawer).findByText(/^Downloading \d+%$/, {}, { timeout: 4000 });
    expect(within(drawer).getByText("Step 1 of 3")).toBeTruthy();

    fireEvent.click(within(drawer).getByRole("button", { name: "Cancel" }));
    await within(drawer).findByText("Cancelled", { selector: "span.font-medium" }, { timeout: 3000 });
    expect(screen.getByRole("button", { name: "Configure Python kernel" })).toBeTruthy();
    expect(screen.queryByText(/Registered the python3 kernel/)).toBeNull();
  });

  it("configures Python with no percentage once the download is over, then Doctor shows it ready", async () => {
    await openDoctor();
    fireEvent.click(await screen.findByRole("button", { name: "Configure Python kernel" }));

    await screen.findByText("Step 2 of 3", {}, { timeout: 8000 });
    expect(screen.queryByText(/Downloading \d+%/)).toBeNull();
    await waitFor(() => expect(screen.queryByRole("group", { name: "Setup progress" })).toBeNull(), {
      timeout: 8000,
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Configure Python kernel" })).toBeNull());
    expect(within(screen.getByRole("region", { name: "Python" })).getByText("Ready")).toBeTruthy();
  }, 20000);

  it("configures Rust one item at a time: the items that need rustc wait, and nothing chains", async () => {
    await openDoctor();
    const rust = await screen.findByRole("region", { name: "Rust" });
    const button = (name: string) => within(rust).getByRole("button", { name }) as HTMLButtonElement;
    expect(within(rust).getAllByText("Requires rustc")).toHaveLength(2);
    expect(button("Configure rust-src component").disabled).toBe(true);
    expect(button("Configure evcxr_jupyter").disabled).toBe(true);

    fireEvent.click(button("Configure rustc not found"));
    const drawer = await within(rust).findByRole("group", { name: "Setup progress" });
    await within(drawer).findByText(/^Downloading \d+%$/, {}, { timeout: 4000 });
    expect(within(drawer).getAllByRole("listitem")).toHaveLength(1);

    // Only the toolchain was installed: rust-src comes with it, the kernel still has to be configured.
    await waitFor(() => expect(within(rust).queryByRole("group", { name: "Setup progress" })).toBeNull(), {
      timeout: 8000,
    });
    await waitFor(() => expect(within(rust).queryByText("Requires rustc")).toBeNull());
    expect(within(rust).getByText("Installed")).toBeTruthy();
    expect(button("Configure evcxr_jupyter").disabled).toBe(false);

    fireEvent.click(button("Configure evcxr_jupyter"));
    await waitFor(() => expect(within(rust).queryByRole("button", { name: "Configure evcxr_jupyter" })).toBeNull(), {
      timeout: 8000,
    });
    expect(within(rust).getAllByText(/^(Verified|Installed|Ready)$/)).toHaveLength(4);
  }, 30000);

  it("from the welcome screen, gives each Rust item its own steps and log on its own row", async () => {
    const fresh: KernbookTransport = {
      ...mockTransport,
      getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir: "" }),
      getOnboardingCompleted: async () => false,
    };
    render(<KernbookApp transport={fresh} />);
    await screen.findByText("Welcome to kernbook");
    // Rust is the second language still missing once Python is ready.
    const configure = await screen.findAllByRole("button", { name: "Configure" });
    fireEvent.click(configure[configure.length - 1]);

    const rust = await screen.findByRole("region", { name: "Rust" });
    const rowOf = (title: string) => screen.getByText(title, { selector: "span" }).closest("div.flex-wrap") as HTMLElement;
    await waitFor(() => expect(within(rust).getAllByRole("group", { name: "Setup progress" }).length).toBe(3), {
      timeout: 3000,
    });
    expect(within(rowOf("rustc not found")).getAllByRole("listitem")).toHaveLength(1);
    expect(within(rowOf("rust-src component")).getAllByRole("listitem")).toHaveLength(1);
    expect(within(rowOf("evcxr_jupyter")).getAllByRole("listitem")).toHaveLength(2);
    expect(within(rowOf("rustc not found")).getByText("Install the Rust toolchain")).toBeTruthy();
    expect(within(rowOf("evcxr_jupyter")).getByText("Build the Rust kernel")).toBeTruthy();
    expect(within(rowOf("evcxr_jupyter")).getByText("Register the Rust kernel")).toBeTruthy();

    // Every drawer closes once its item is ready.
    await waitFor(() => expect(within(rust).queryByRole("group", { name: "Setup progress" })).toBeNull(), {
      timeout: 15000,
    });
    expect(within(rust).getAllByText(/^(Verified|Installed|Ready)$/)).toHaveLength(4);
  }, 30000);
});
