// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { KernelDescriptor, KernbookTransport } from "../ports";
import { RuntimesView } from "./RuntimesView";

afterEach(cleanup);

const renderWith = (transport: KernbookTransport, trusted = true) =>
  render(
    <TransportProvider transport={transport}>
      <RuntimesView trusted={trusted} onKernelChange={() => {}} />
    </TransportProvider>,
  );

describe("RuntimesView", () => {
  it("does not claim that no kernel exists while it is still looking", async () => {
    let release: (kernels: KernelDescriptor[]) => void = () => {};
    renderWith({ ...mockTransport, discoverKernels: () => new Promise((resolve) => (release = resolve)) });
    await screen.findByText("Looking for kernels…");
    expect(screen.queryByText(/No kernel detected/)).toBeNull();
    release([]);
    await waitFor(() => expect(screen.getByText(/No kernel detected/)).toBeTruthy());
  });

  it("keeps Start disabled until the folder is trusted", async () => {
    const kernel: KernelDescriptor = {
      name: "python3",
      display_name: "Python 3",
      language: "python",
      spec_dir: "/k/python3",
    };
    renderWith({ ...mockTransport, discoverKernels: async () => [kernel] }, false);
    const start = await screen.findByRole("button", { name: "Start" });
    expect((start as HTMLButtonElement).disabled).toBe(true);
  });
});
