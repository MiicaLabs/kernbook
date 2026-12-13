// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { DoctorCheck, KernbookTransport, SetupEvent } from "../ports";
import { languageItems, percentOf, useAutoConfigure } from "./use-auto-configure";

const check = (
  id: string,
  language: DoctorCheck["language"],
  fix_steps: string[],
  severity: DoctorCheck["severity"] = "error",
): DoctorCheck => ({ id, title: id, detail: "", badge: "", severity, language, fix_steps });

const checks = [
  check("python", "python", ["uv-install", "python-env", "python-register"]),
  check("rustc", "rust", ["rustup-install"]),
  check("rust-src", "rust", ["rustup-install", "rust-src"], "warning"),
  check("evcxr", "rust", ["evcxr-install", "evcxr-register"]),
  check("xcode-clt", "rust", ["xcode-clt"], "ok"),
];

describe("languageItems", () => {
  it("gives each failing check its own steps, and a shared step to the first check only", () => {
    expect(languageItems(checks, "rust")).toEqual([
      { owner: "rustc", steps: ["rustup-install"] },
      { owner: "rust-src", steps: ["rust-src"] },
      { owner: "evcxr", steps: ["evcxr-install", "evcxr-register"] },
    ]);
  });

  it("scopes the items to one language and skips what is ready or has no step", () => {
    expect(languageItems(checks, "python")).toEqual([
      { owner: "python", steps: ["uv-install", "python-env", "python-register"] },
    ]);
    expect(languageItems([check("rustc", "rust", [])], "rust")).toEqual([]);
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

    await act(() => result.current.start([{ owner: "python", steps: ["python-register", "uv-install", "python-env"] }]));

    expect(autoConfigure.mock.calls[0][0]).toEqual(["uv-install", "python-env", "python-register"]);
    expect(result.current.run.language).toBe("python");
    // A host that never closed the running step leaves it failed, not spinning.
    expect(result.current.run.steps.map((s) => [s.id, s.state, s.owner])).toEqual([
      ["uv-install", "ok", "python"],
      ["python-env", "failed", "python"],
      ["python-register", "pending", "python"],
    ]);
    expect(result.current.run.logs.map((l) => [l.step, l.text])).toEqual([
      ["uv-install", "Downloading uv"],
      ["uv-install", "SHA-256 verified"],
      ["python-env", "warning: something"],
    ]);
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("gives each step to its item, times it and tracks a download's real progress", async () => {
    let emit: (e: SetupEvent) => void = () => {};
    let finish: () => void = () => {};
    const autoConfigure = vi.fn(
      (_s: string[], onEvent: (e: SetupEvent) => void) =>
        new Promise<void>((resolve) => {
          emit = onEvent;
          finish = resolve;
        }),
    );
    const { result } = renderHook(() => useAutoConfigure(() => {}), {
      wrapper: withTransport({ ...mockTransport, autoConfigure }),
    });
    void act(
      () =>
        void result.current.start([
          { owner: "rustc", steps: ["rustup-install"] },
          { owner: "evcxr", steps: ["evcxr-install", "evcxr-register"] },
        ]),
    );
    await waitFor(() => expect(result.current.run.running).toBe(true));
    const owners = () => result.current.run.steps.map((s) => `${s.id}:${s.owner}:${s.state}`);
    expect(owners()).toEqual([
      "rustup-install:rustc:pending",
      "evcxr-install:evcxr:pending",
      "evcxr-register:evcxr:pending",
    ]);
    expect(result.current.run.steps.every((s) => s.startedAt === null)).toBe(true);

    act(() => emit({ type: "step_started", step: "rustup-install" }));
    expect(result.current.run.steps[0].startedAt).not.toBeNull();
    act(() => emit({ type: "progress", step: "rustup-install", current_bytes: 5, total_bytes: 20 }));
    expect(result.current.run.progress).toEqual({ step: "rustup-install", currentBytes: 5, totalBytes: 20 });
    expect(percentOf(result.current.run.progress ?? { currentBytes: 0, totalBytes: 0 })).toBe(25);

    act(() => emit({ type: "step_finished", step: "rustup-install", ok: true }));
    expect(result.current.run.progress).toBeNull();
    expect(result.current.run.steps[0].endedAt).not.toBeNull();
    act(() => emit({ type: "step_started", step: "evcxr-install" }));
    act(() => emit({ type: "output", step: "evcxr-install", stream: "stdout", text: "Compiling evcxr" }));
    expect(result.current.run.logs).toEqual([{ step: "evcxr-install", stream: "stdout", text: "Compiling evcxr" }]);

    act(() => emit({ type: "step_finished", step: "evcxr-install", ok: false }));
    act(() => emit({ type: "done", ok: false, cancelled: false }));
    await act(async () => finish());
    await waitFor(() => expect(result.current.run.running).toBe(false));
    expect(owners()).toEqual([
      "rustup-install:rustc:ok",
      "evcxr-install:evcxr:failed",
      "evcxr-register:evcxr:pending",
    ]);
  });

  it("never turns an unknown total into a percentage", () => {
    expect(percentOf({ currentBytes: 5, totalBytes: 0 })).toBe(0);
    expect(percentOf({ currentBytes: 30, totalBytes: 20 })).toBe(100);
  });

  it("records no language when a run spans several", async () => {
    const { result } = renderHook(() => useAutoConfigure(() => {}), {
      wrapper: withTransport({ ...mockTransport, autoConfigure: async () => {} }),
    });
    await act(() => result.current.start([
        { owner: "python", steps: ["uv-install"] },
        { owner: "rustc", steps: ["rustup-install"] },
      ]));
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

    void act(() => void result.current.start([{ owner: "rustc", steps: ["rustup-install"] }]));
    await waitFor(() => expect(result.current.run.running).toBe(true));
    act(() => result.current.cancel());
    await waitFor(() => expect(result.current.run.outcome).toBe("cancelled"));
    expect(cancelAutoConfigure).toHaveBeenCalledOnce();
    await waitFor(() => expect(result.current.run.running).toBe(false));
  });
});
