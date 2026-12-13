// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SetupRun, SetupStep, StepState } from "../hooks/use-auto-configure";
import { clock, SetupProgress, showsDrawer } from "./SetupProgress";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const step = (id: string, state: StepState, owner = "python", over: Partial<SetupStep> = {}): SetupStep => ({
  id,
  state,
  owner,
  startedAt: state === "pending" ? null : Date.now(),
  endedAt: state === "ok" || state === "failed" ? Date.now() : null,
  ...over,
});

const run = (over: Partial<SetupRun> = {}): SetupRun => ({
  running: true,
  language: "python",
  steps: [step("uv-install", "running")],
  logs: [],
  progress: null,
  outcome: null,
  ...over,
});

const view = (r: SetupRun, owner = "python", onCancel = () => {}) =>
  render(<SetupProgress run={r} owner={owner} onCancel={onCancel} />);

describe("clock", () => {
  it("writes minutes and zero-padded seconds", () => {
    expect([clock(0), clock(14_000), clock(61_900), clock(-5)]).toEqual(["0:00", "0:14", "1:01", "0:00"]);
  });
});

describe("SetupProgress", () => {
  const python = [step("uv-install", "ok"), step("python-env", "running"), step("python-register", "pending")];

  it("shows the state of every step of the item and which one is current", () => {
    view(run({ steps: python }));
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("div")?.textContent)).toEqual([
      "Download uvDone",
      "Create the Python environmentIn progress",
      "Register the Python kernelWaiting",
    ]);
    expect(items[1].getAttribute("aria-current")).toBe("step");
    expect(items[0].getAttribute("aria-current")).toBeNull();
  });

  it("shows only the steps and the log lines of its own item", () => {
    const steps = [
      step("rustup-install", "ok", "rustc"),
      step("rust-src", "ok", "rust-src"),
      step("evcxr-install", "running", "evcxr"),
      step("evcxr-register", "pending", "evcxr"),
    ];
    const logs = [
      { step: "rustup-install", stream: "stdout" as const, text: "info: installed rustc" },
      { step: "evcxr-install", stream: "stdout" as const, text: "Compiling evcxr_jupyter v0.23.0" },
    ];
    view(run({ steps, logs, language: "rust" }), "evcxr");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByText("Install the Rust toolchain")).toBeNull();
    expect(screen.getByText("Compiling evcxr_jupyter v0.23.0")).toBeTruthy(); // latest line, under the step
    fireEvent.click(screen.getByRole("button", { name: "Show log" }));
    expect(screen.getByRole("log").textContent).toBe("Compiling evcxr_jupyter v0.23.0");
  });

  it("shows a percentage only for a download of known size, on that step", () => {
    view(
      run({
        steps: [step("uv-install", "running")],
        progress: { step: "uv-install", currentBytes: 42, totalBytes: 100 },
      }),
    );
    expect(screen.getByText("Downloading 42%")).toBeTruthy();
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("42");
    expect(bar.querySelector(".setup-progress-bar")).toBeNull();
  });

  it("ignores the download progress of another item's step", () => {
    view(
      run({
        steps: [step("python-env", "running")],
        progress: { step: "uv-install", currentBytes: 42, totalBytes: 100 },
      }),
    );
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("slides a bar with no number when the work has no known size", () => {
    view(run({ steps: python }));
    expect(screen.queryByText(/%/)).toBeNull();
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
    // The sliding class stops under prefers-reduced-motion (tokens.css).
    expect(bar.querySelector(".setup-progress-bar")).not.toBeNull();
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    expect(bar.querySelectorAll("[data-slot=progress-track]")).toHaveLength(1);
  });

  it("queues an item whose steps have not started, with no clock and no Cancel", () => {
    view(run({ steps: [step("rust-src", "pending", "rust-src"), step("uv-install", "running")] }), "rust-src");
    expect(screen.getByText("Queued")).toBeTruthy();
    expect(screen.queryByLabelText("Elapsed time")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show log" })).toBeNull(); // nothing to show yet
  });

  it("says Done for an item that finished while another is still going", () => {
    view(run({ steps: [step("rust-src", "ok", "rust-src"), step("evcxr-install", "running", "evcxr")] }), "rust-src");
    expect(screen.getByText("Done", { selector: "span.font-medium" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("marks the step that stopped, with its last line as the reason", () => {
    view(
      run({
        running: false,
        outcome: "failed",
        steps: [step("uv-install", "ok"), step("python-env", "failed"), step("python-register", "pending")],
        logs: [{ step: "python-env", stream: "stderr", text: "error: no interpreter found" }],
      }),
    );
    expect(screen.getByText("Stopped on an error")).toBeTruthy();
    const failed = screen.getAllByRole("listitem")[1];
    expect(failed.querySelector("div")?.textContent).toBe("Create the Python environmentStopped");
    expect(within(failed).getByText("error: no interpreter found")).toBeTruthy();
    expect(within(screen.getAllByRole("listitem")[2]).getByText("Skipped")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("calls the step cancelled when the run was cancelled, with no line left under it", () => {
    view(
      run({
        running: false,
        outcome: "cancelled",
        steps: [step("uv-install", "failed")],
        logs: [{ step: "uv-install", stream: "stdout", text: "uv 0.13.15 installed" }],
      }),
    );
    expect(screen.getAllByText("Cancelled")).toHaveLength(2); // the title and the step
    expect(screen.queryByText("uv 0.13.15 installed")).toBeNull();
  });

  it("counts the item's own elapsed time and freezes it once its steps end", () => {
    const t0 = Date.now();
    const { rerender } = view(run({ steps: [step("uv-install", "running", "python", { startedAt: t0 })] }));
    expect(screen.getByLabelText("Elapsed time").textContent).toBe("0:00");
    act(() => void vi.advanceTimersByTime(14_000));
    expect(screen.getByLabelText("Elapsed time").textContent).toBe("0:14");
    const ended = step("uv-install", "ok", "python", { startedAt: t0, endedAt: t0 + 14_000 });
    rerender(<SetupProgress run={run({ steps: [ended, step("rust-src", "running", "rust-src")] })} owner="python" onCancel={() => {}} />);
    act(() => void vi.advanceTimersByTime(30_000));
    expect(screen.getByLabelText("Elapsed time").textContent).toBe("0:14");
  });

  it("offers Cancel on the item being worked on", () => {
    const onCancel = vi.fn();
    view(run({ steps: python }), "python", onCancel);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("hides and shows the log", () => {
    view(run({ logs: [{ step: "uv-install", stream: "stdout", text: "line one" }] }));
    expect(screen.queryByRole("log")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show log" }));
    expect(screen.getByRole("log").textContent).toContain("line one");
    fireEvent.click(screen.getByRole("button", { name: "Hide log" }));
    expect(screen.queryByRole("log")).toBeNull();
  });

  it("follows the newest line until the reader scrolls up", () => {
    const line = (n: number) => ({ step: "uv-install", stream: "stdout" as const, text: `line ${n}` });
    const { rerender } = view(run({ logs: [line(1)] }));
    fireEvent.click(screen.getByRole("button", { name: "Show log" }));
    const log = screen.getByRole("log");
    // jsdom has no layout: give the log a 400 px content in a 100 px window.
    Object.defineProperty(log, "scrollHeight", { configurable: true, value: 400 });
    Object.defineProperty(log, "clientHeight", { configurable: true, value: 100 });
    const again = (...n: number[]) =>
      rerender(<SetupProgress run={run({ logs: n.map(line) })} owner="python" onCancel={() => {}} />);

    again(1, 2);
    expect(log.scrollTop).toBe(400);
    log.scrollTop = 0; // the reader scrolls up
    fireEvent.scroll(log);
    again(1, 2, 3);
    expect(log.scrollTop).toBe(0);
    log.scrollTop = 300; // and comes back to the bottom
    fireEvent.scroll(log);
    again(1, 2, 3, 4);
    expect(log.scrollTop).toBe(400);
  });
});

describe("showsDrawer", () => {
  const steps = [step("rust-src", "ok", "rust-src"), step("evcxr-install", "running", "evcxr")];

  it("opens only on rows that own a step of the run", () => {
    expect(showsDrawer(run({ steps }), "evcxr")).toBe(true);
    expect(showsDrawer(run({ steps }), "rust-src")).toBe(true); // finished, still shown while the run goes on
    expect(showsDrawer(run({ steps }), "rustc")).toBe(false);
  });

  it("after the run, keeps only the rows that stopped or never started, and none on success", () => {
    const failed = [step("rust-src", "ok", "rust-src"), step("evcxr-install", "failed", "evcxr")];
    expect(showsDrawer(run({ running: false, outcome: "failed", steps: failed }), "evcxr")).toBe(true);
    expect(showsDrawer(run({ running: false, outcome: "failed", steps: failed }), "rust-src")).toBe(false);
    const ok = [step("rust-src", "ok", "rust-src")];
    expect(showsDrawer(run({ running: false, outcome: "ok", steps: ok }), "rust-src")).toBe(false);
  });
});
