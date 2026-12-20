// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { DoctorCheck, KernelDescriptor, KernbookTransport, PoolStateDto } from "../ports";
import { RuntimesView } from "./RuntimesView";

afterEach(cleanup);

const renderWith = (transport: KernbookTransport, trusted = true, checks: DoctorCheck[] = []) =>
  render(
    <TransportProvider transport={transport}>
      <RuntimesView trusted={trusted} onKernelChange={() => {}} checks={checks} />
    </TransportProvider>,
  );

describe("RuntimesView", () => {
  it("reads the kernels again when the app's checks change, as after an Auto-Configure run", async () => {
    const discoverKernels = vi.fn(async () => []);
    const transport = { ...mockTransport, discoverKernels };
    const view = (checks: DoctorCheck[]) => (
      <TransportProvider transport={transport}>
        <RuntimesView trusted onKernelChange={() => {}} checks={checks} />
      </TransportProvider>
    );
    const { rerender } = render(view([]));
    await waitFor(() => expect(discoverKernels).toHaveBeenCalledTimes(1));
    rerender(view([]));
    await waitFor(() => expect(discoverKernels).toHaveBeenCalledTimes(2));
  });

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

describe("RuntimesView Deno and Go", () => {
  const check = (id: string, title: string, language: "typescript" | "go", badge: string): DoctorCheck => ({
    id,
    title,
    detail: `${title} detail`,
    badge,
    severity: badge === "Verified" ? "ok" : "warning",
    language,
    remediation_cmd: badge === "Verified" ? null : `install-${id}`,
    fix_steps: [],
  });

  it("shows a detected Deno without install guidance", async () => {
    renderWith(mockTransport, true, [check("deno_runtime", "deno 2.1.0", "typescript", "Verified")]);
    const card = await screen.findByTestId("runtime-deno_runtime");
    expect(card.textContent).toContain("deno 2.1.0");
    expect(card.textContent).toContain("Verified");
    expect(screen.queryByRole("button", { name: /Copy command/ })).toBeNull();
  });

  it("shows a missing Go toolchain and GoNB with a copyable command, as a warning", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderWith(mockTransport, true, [
      check("go_toolchain", "go", "go", "Missing"),
      check("gonb_kernel", "gonb", "go", "Missing"),
      check("python", "ignored", "typescript", "Missing"),
    ]);
    await screen.findByTestId("runtime-go_toolchain");
    expect(screen.queryByTestId("runtime-python")).toBeNull();
    expect(document.body.innerHTML).not.toContain("bg-error-container");
    fireEvent.click(screen.getByRole("button", { name: "Copy command for gonb" }));
    expect(writeText).toHaveBeenCalledWith("install-gonb_kernel");
  });

});
