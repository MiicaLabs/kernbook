// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { KernelDescriptor, KernbookTransport } from "../ports";
import { RuntimesView } from "./RuntimesView";

afterEach(cleanup);

const renderWith = (transport: KernbookTransport) =>
  render(
    <TransportProvider transport={transport}>
      <RuntimesView onKernelChange={() => {}} />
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
});
