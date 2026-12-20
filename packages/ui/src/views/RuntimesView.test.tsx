// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { DoctorCheck, KernelDescriptor, KernbookTransport, PoolStateDto } from "../ports";
import { RuntimesView } from "./RuntimesView";

afterEach(cleanup);

const view = (
  transport: KernbookTransport,
  { trusted = true, checks = [], kernels = [], onDiscover = async () => {} }: Partial<ComponentProps<typeof RuntimesView>> = {},
) => (
  <TransportProvider transport={transport}>
    <RuntimesView trusted={trusted} onKernelChange={() => {}} kernels={kernels} onDiscover={onDiscover} checks={checks} />
  </TransportProvider>
);

const renderWith = (transport: KernbookTransport, props: Partial<ComponentProps<typeof RuntimesView>> = {}) =>
  render(view(transport, props));

const kernel: KernelDescriptor = { name: "python3", display_name: "Python 3", language: "python", spec_dir: "/k/python3" };

describe("RuntimesView", () => {
  it("lists the kernels the app discovered, as they change after an Auto-Configure run", async () => {
    const discoverKernels = vi.fn(async () => []);
    const transport = { ...mockTransport, discoverKernels };
    const { rerender } = renderWith(transport, { kernels: [] });
    expect(screen.queryByText("Python 3")).toBeNull();
    rerender(view(transport, { kernels: [kernel] }));
    expect(screen.getByText("Python 3")).toBeTruthy();
    expect(discoverKernels).not.toHaveBeenCalled();
  });

  it("runs the app's discovery from Discover", async () => {
    const onDiscover = vi.fn(async () => {});
    renderWith(mockTransport, { onDiscover });
    fireEvent.click(await screen.findByRole("button", { name: /Discover/ }));
    expect(onDiscover).toHaveBeenCalledOnce();
  });

  it("keeps the newest status when an older read ends last", async () => {
    const status = await mockTransport.getRuntimeStatus();
    const releases: Array<() => void> = [];
    let call = 0;
    const getRuntimeStatus = vi.fn(
      () =>
        new Promise<typeof status>((resolve) => {
          const active_kernel = call++ === 0 ? "stale-kernel" : "python3";
          releases.push(() => resolve({ ...status, active_kernel }));
        }),
    );
    renderWith({ ...mockTransport, getRuntimeStatus }, { kernels: [kernel] });
    await waitFor(() => expect(releases).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /Discover/ }));
    await waitFor(() => expect(releases).toHaveLength(2));
    await act(async () => releases[1]());
    await waitFor(() => expect(screen.getByText("Running")).toBeTruthy());
    await act(async () => releases[0]());
    expect(screen.getByText("Running")).toBeTruthy();
  });

  it("does not claim that no kernel exists while it is still looking", () => {
    const { rerender } = renderWith(mockTransport, { kernels: null });
    expect(screen.getByText("Looking for kernels…")).toBeTruthy();
    expect(screen.queryByText(/No kernel detected/)).toBeNull();
    rerender(view(mockTransport, { kernels: [] }));
    expect(screen.getByText(/No kernel detected/)).toBeTruthy();
  });

  it("keeps Start disabled until the folder is trusted", async () => {
    renderWith(mockTransport, { trusted: false, kernels: [kernel] });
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
    renderWith(mockTransport, { checks: [check("deno_runtime", "deno 2.1.0", "typescript", "Verified")] });
    const card = await screen.findByTestId("runtime-deno_runtime");
    expect(card.textContent).toContain("deno 2.1.0");
    expect(card.textContent).toContain("Verified");
    expect(screen.queryByRole("button", { name: /Copy command/ })).toBeNull();
  });

  it("shows a missing Go toolchain and GoNB with a copyable command, as a warning", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderWith(mockTransport, {
      checks: [
        check("go_toolchain", "go", "go", "Missing"),
        check("gonb_kernel", "gonb", "go", "Missing"),
        check("python", "ignored", "typescript", "Missing"),
      ],
    });
    await screen.findByTestId("runtime-go_toolchain");
    expect(screen.queryByTestId("runtime-python")).toBeNull();
    expect(document.body.innerHTML).not.toContain("bg-error-container");
    fireEvent.click(screen.getByRole("button", { name: "Copy command for gonb" }));
    expect(writeText).toHaveBeenCalledWith("install-gonb_kernel");
  });

});
