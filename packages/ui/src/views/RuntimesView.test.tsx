// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { KernelDescriptor, KernbookTransport, PoolStateDto } from "../ports";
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

describe("RuntimesView pre-warm", () => {
  it("shows the pool state and follows its changes", async () => {
    let push: (state: PoolStateDto) => void = () => {};
    const pool: PoolStateDto = { rust: { state: "warming" }, attached: [], prewarm_enabled: true, timing: null };
    renderWith({
      ...mockTransport,
      getPoolState: async () => pool,
      onPoolStateChanged: (cb) => {
        push = cb;
        return () => {};
      },
    });
    await waitFor(() => expect(screen.getByTestId("pool-state-badge").textContent).toBe("Warming"));
    act(() => push({ ...pool, rust: { state: "warm", warmed_at_ms: 5 } }));
    expect(screen.getByTestId("pool-state-badge").textContent).toBe("Warm");
  });

  it("shows the measured timings", async () => {
    renderWith({
      ...mockTransport,
      getKernelTiming: async () => ({
        spawn_to_ready_ms: 2400,
        warmup_cell_ms: 660,
        first_user_cell_ms: 450,
        first_user_from_warm_slot: true,
      }),
    });
    await waitFor(() => expect(screen.getByTestId("kernel-timing-first-user").textContent).toContain("450 ms"));
  });
});
