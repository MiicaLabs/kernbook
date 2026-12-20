// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
    fireEvent.click(await screen.findByRole("button", { name: "Configure rustc not found" }));
    const drawer = await screen.findByRole("group", { name: "Setup progress" });
    expect(within(drawer.parentElement as HTMLElement).getByText("rustc not found")).toBeTruthy();
    await within(drawer).findByText(/^Downloading \d+%$/, {}, { timeout: 4000 });

    fireEvent.click(within(drawer).getByRole("button", { name: "Cancel" }));
    await within(drawer).findByText("Cancelled", { selector: "span.font-medium" }, { timeout: 3000 });
    expect(screen.getByRole("button", { name: "Configure rustc not found" })).toBeTruthy();
  });

  it("configures Python with no download, then Doctor shows it ready", async () => {
    await openDoctor();
    fireEvent.click(await screen.findByRole("button", { name: "Configure Python kernel" }));

    await screen.findByText("Step 2 of 2", {}, { timeout: 8000 });
    expect(screen.queryByText(/Downloading \d+%/)).toBeNull();
    await waitFor(() => expect(screen.queryByRole("group", { name: "Setup progress" })).toBeNull(), {
      timeout: 8000,
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Configure Python kernel" })).toBeNull());
    expect(within(screen.getByRole("region", { name: "Python" })).getByText("Ready")).toBeTruthy();
  }, 20000);

  it("re-checks the kernel pool once a setup run finishes", async () => {
    const triggerPostPaintPrewarm = vi.fn().mockResolvedValue(undefined);
    render(<KernbookApp transport={{ ...mockTransport, triggerPostPaintPrewarm }} />);
    // The pre-warm the app asks for on its own after the first paint comes first.
    await waitFor(() => expect(triggerPostPaintPrewarm).toHaveBeenCalledTimes(1), { timeout: 4000 });
    fireEvent.click(await screen.findByRole("button", { name: /Doctor/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Configure Python kernel" }));
    await waitFor(() => expect(triggerPostPaintPrewarm).toHaveBeenCalledTimes(2), { timeout: 10000 });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Configure Python kernel" })).toBeNull());
  }, 20000);

  it("configures Rust one item at a time: rust-src waits for rustc, and nothing chains", async () => {
    await openDoctor();
    const rust = await screen.findByRole("region", { name: "Rust" });
    const button = (name: string) => within(rust).getByRole("button", { name }) as HTMLButtonElement;
    expect(within(rust).getAllByText("Requires rustc")).toHaveLength(1);
    expect(button("Configure rust-src component").disabled).toBe(true);
    // The bundled kernel only has to be registered, which needs no compiler.
    expect(button("Configure evcxr_jupyter").disabled).toBe(false);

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

  it("from onboarding, sets up Rust in place and shows it ready without leaving the step", async () => {
    const fresh: KernbookTransport = {
      ...mockTransport,
      getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir: "" }),
      getOnboardingCompleted: async () => false,
    };
    render(<KernbookApp transport={fresh} />);
    await screen.findByText("Plain Markdown notebooks that actually run.");
    fireEvent.click(screen.getByRole("button", { name: "Get started" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your runtimes" });

    const rustRow = () => screen.getByText("Rust", { selector: "li p" }).closest("li") as HTMLElement;
    fireEvent.click(await within(rustRow()).findByRole("button", { name: "Auto-Configure" }));
    expect(await within(rustRow()).findByText("Configuring…")).toBeTruthy();
    await waitFor(() => expect(within(rustRow()).getByText("Ready")).toBeTruthy(), { timeout: 15000 });
    expect(screen.getByRole("heading", { name: "Check your runtimes" })).toBeTruthy();
  }, 30000);
});
