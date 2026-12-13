// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mockTransport } from "./context/transport-context";
import { KernbookApp } from "./KernbookApp";

afterEach(cleanup);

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
  it("cancels a run from the live panel and leaves the language unconfigured", async () => {
    await openDoctor();
    fireEvent.click(await screen.findByRole("button", { name: "Configure Python" }));
    await screen.findByText("Configuring Python");
    await screen.findByText(/Downloading https:\/\/github\.com\/astral-sh\/uv/);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await screen.findByText("Cancelled", {}, { timeout: 3000 });
    expect(screen.getByRole("button", { name: "Configure Python" })).toBeTruthy();
    expect(screen.queryByText(/python3 kernel in the app/)).toBeNull();
  });

  it("configures Python with a live log, then Doctor shows it ready without a restart", async () => {
    await openDoctor();
    fireEvent.click(await screen.findByRole("button", { name: "Configure Python" }));

    await screen.findByText(/SHA-256 verified: fd5de59c/, {}, { timeout: 5000 });
    await screen.findByText("Done", {}, { timeout: 8000 });
    expect(screen.getByText(/Registered the python3 kernel/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Configure Python" })).toBeNull());
    expect(within(screen.getByRole("region", { name: "Python" })).getByText("Ready")).toBeTruthy();
  }, 20000);
});
