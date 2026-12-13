// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { DoctorCheck, KernbookTransport, SetupEvent } from "../ports";
import { pendingFixSteps, useAutoConfigure } from "./use-auto-configure";

const check = (
  id: string,
  language: DoctorCheck["language"],
  fix_steps: string[],
  severity: DoctorCheck["severity"] = "error",
): DoctorCheck => ({ id, title: id, detail: "", badge: "", severity, language, fix_steps });

const checks = [
  check("python", "python", ["uv-install", "python-env", "python-register"]),
  check("rustc", "rust", ["rustup-install"]),
  check("rust-src", "rust", ["rustup-install"], "warning"),
  check("xcode-clt", "rust", ["xcode-clt"], "ok"),
];

describe("pendingFixSteps", () => {
  it("lists each step of the failing checks once", () => {
    expect(pendingFixSteps(checks)).toEqual(["uv-install", "python-env", "python-register", "rustup-install"]);
  });

  it("scopes the steps to one language, so Python never pulls in Rust and the other way round", () => {
    expect(pendingFixSteps(checks, "python")).toEqual(["uv-install", "python-env", "python-register"]);
    expect(pendingFixSteps(checks, "rust")).toEqual(["rustup-install"]);
    expect(pendingFixSteps([check("rustc", "rust", [])], "rust")).toEqual([]);
  });
});

const withTransport = (transport: KernbookTransport) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <TransportProvider transport={transport}>{children}</TransportProvider>;
  };

describe("useAutoConfigure", () => {
  it("runs the steps in order, follows the live log and refreshes at the end", async () => {
    const autoConfigure = vi.fn(async (_steps: string[], onEvent: (e: SetupEvent) => void) => {
      onEvent({ type: "step_started", step: "uv-install" });
      onEvent({ type: "output", step: "uv-install", stream: "stdout", text: "Downloading uv" });
      onEvent({ type: "output", step: "uv-install", stream: "stdout", text: "SHA-256 verified" });
      onEvent({ type: "step_finished", step: "uv-install", ok: true });
      onEvent({ type: "step_started", step: "python-env" });
      onEvent({ type: "output", step: "python-env", stream: "stderr", text: "warning: something" });
    });
    const onFinished = vi.fn();
    const { result } = renderHook(() => useAutoConfigure(onFinished), {
      wrapper: withTransport({ ...mockTransport, autoConfigure }),
    });

    await act(() => result.current.start(["python-register", "uv-install", "python-env"]));

    expect(autoConfigure.mock.calls[0][0]).toEqual(["uv-install", "python-env", "python-register"]);
    expect(result.current.run.language).toBe("python");
    expect(result.current.run.steps).toEqual([
      { id: "uv-install", state: "ok" },
      { id: "python-env", state: "running" },
      { id: "python-register", state: "pending" },
    ]);
    expect(result.current.run.logs.map((l) => l.text)).toEqual([
      "Downloading uv",
      "SHA-256 verified",
      "warning: something",
    ]);
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("records no language when a run spans several", async () => {
    const { result } = renderHook(() => useAutoConfigure(() => {}), {
      wrapper: withTransport({ ...mockTransport, autoConfigure: async () => {} }),
    });
    await act(() => result.current.start(["uv-install", "rustup-install"]));
    expect(result.current.run.language).toBeNull();
  });

  it("cancels through the transport and reports the run as cancelled", async () => {
    let finish: () => void = () => {};
    const autoConfigure = vi.fn(
      (_steps: string[], onEvent: (e: SetupEvent) => void) =>
        new Promise<void>((resolve) => {
          finish = () => {
            onEvent({ type: "done", ok: false, cancelled: true });
            resolve();
          };
        }),
    );
    const cancelAutoConfigure = vi.fn(async () => finish());
    const { result } = renderHook(() => useAutoConfigure(() => {}), {
      wrapper: withTransport({ ...mockTransport, autoConfigure, cancelAutoConfigure }),
    });

    void act(() => void result.current.start(["rustup-install"]));
    await waitFor(() => expect(result.current.run.running).toBe(true));
    act(() => result.current.cancel());
    await waitFor(() => expect(result.current.run.outcome).toBe("cancelled"));
    expect(cancelAutoConfigure).toHaveBeenCalledOnce();
    await waitFor(() => expect(result.current.run.running).toBe(false));
  });
});
