// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../../context/transport-context";
import type { BackgroundTaskState } from "../../ports";
import type { TaskSnapshot } from "../../stores/pinnedStore";
import { CellPinControl } from "./CellPinControl";
import { PinnedBar, type PinnedBarItem } from "./PinnedBar";

afterEach(cleanup);

const task = (state: BackgroundTaskState, ports: number[] = [], logs: TaskSnapshot["logs"] = []): TaskSnapshot => ({ state, ports, logs });
const running = (ports: number[]) => task({ state: "running", pid: 1, ports, started_at_ms: 0 }, ports);

const shortcut: PinnedBarItem = { cellId: "s", pin: "shortcut", preview: "df.head()", lastRun: "Ran in 12 ms" };
const background: PinnedBarItem = { cellId: "b", pin: "background", preview: "serve()" };

const setup = (items: PinnedBarItem[], tasks: Record<string, TaskSnapshot> = {}) => {
  const cb = { onRun: vi.fn(), onJump: vi.fn(), onStart: vi.fn(), onStop: vi.fn(), onRestart: vi.fn() };
  const openExternalUrl = vi.fn().mockResolvedValue(undefined);
  render(
    <TransportProvider transport={{ ...mockTransport, openExternalUrl }}>
      <PinnedBar items={items} tasks={tasks} {...cb} />
    </TransportProvider>,
  );
  return { ...cb, openExternalUrl };
};

describe("PinnedBar", () => {
  it("renders nothing while no cell is pinned", () => {
    setup([]);
    expect(screen.queryByTestId("pinned-bar")).toBeNull();
  });

  it("gives a shortcut cell Run, Jump and its last run, without task controls", () => {
    const cb = setup([shortcut]);
    expect(screen.getByText("df.head()")).toBeTruthy();
    expect(screen.getByText("Ran in 12 ms")).toBeTruthy();
    fireEvent.click(screen.getByTestId("pinned-run"));
    fireEvent.click(screen.getByTestId("pinned-jump"));
    expect(cb.onRun).toHaveBeenCalledWith("s");
    expect(cb.onJump).toHaveBeenCalledWith("s");
    for (const id of ["pinned-start", "pinned-stop", "pinned-restart", "pinned-status", "pinned-port"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it("gives a background cell a status and controls, but no Run", () => {
    setup([background]);
    expect(screen.getByTestId("pinned-status").textContent).toBe("Stopped");
    expect(screen.queryByTestId("pinned-run")).toBeNull();
  });

  it.each([
    ["stopped", task({ state: "stopped" }), "Stopped", { start: true, stop: false, restart: true }],
    ["building", task({ state: "building" }), "Building", { start: false, stop: true, restart: true }],
    ["running", running([]), "Running", { start: false, stop: true, restart: true }],
    ["failed", task({ state: "failed", message: "boom" }), "Failed", { start: true, stop: false, restart: true }],
    ["stopping", task({ state: "stopping" }), "Stopping", { start: false, stop: false, restart: false }],
  ])("enables the right controls while %s", (_n, snapshot, label, enabled) => {
    setup([background], { b: snapshot });
    expect(screen.getByTestId("pinned-status").textContent).toBe(label);
    expect((screen.getByTestId("pinned-start") as HTMLButtonElement).disabled).toBe(!enabled.start);
    expect((screen.getByTestId("pinned-stop") as HTMLButtonElement).disabled).toBe(!enabled.stop);
    expect((screen.getByTestId("pinned-restart") as HTMLButtonElement).disabled).toBe(!enabled.restart);
  });

  it("calls Start, Stop and Restart with the cell id", () => {
    const cb = setup([background], { b: running([]) });
    fireEvent.click(screen.getByTestId("pinned-stop"));
    fireEvent.click(screen.getByTestId("pinned-restart"));
    expect(cb.onStop).toHaveBeenCalledWith("b");
    expect(cb.onRestart).toHaveBeenCalledWith("b");
    cleanup();
    const again = setup([background]);
    fireEvent.click(screen.getByTestId("pinned-start"));
    expect(again.onStart).toHaveBeenCalledWith("b");
  });

  it("shows the port badge only for a running task, built as a loopback URL", () => {
    const cb = setup([background], { b: running([8080]) });
    const badge = screen.getByTestId("pinned-port");
    expect(badge.textContent).toBe("localhost:8080");
    expect(badge.getAttribute("data-url")).toBe("http://127.0.0.1:8080");
    fireEvent.click(badge);
    expect(cb.openExternalUrl).toHaveBeenCalledWith("http://127.0.0.1:8080");
  });

  it("shows no badge when stopped, when no port was detected, or for an invalid port", () => {
    setup([background], { b: task({ state: "stopped" }, [8080]) });
    expect(screen.queryByTestId("pinned-port")).toBeNull();
    cleanup();
    setup([background], { b: running([]) });
    expect(screen.queryByTestId("pinned-port")).toBeNull();
    cleanup();
    setup([background], { b: running([70000, 0]) });
    expect(screen.queryByTestId("pinned-port")).toBeNull();
  });

  it("never turns a url in the logs into a badge", () => {
    setup([background], { b: task({ state: "running", pid: 1, ports: [], started_at_ms: 0 }, [], [{ stream: "stdout", text: "see https://evil.test:9999" }]) });
    expect(screen.queryByTestId("pinned-port")).toBeNull();
  });

  it("expands the log drawer on demand and prints logs as text", () => {
    setup([background], { b: task({ state: "running", pid: 1, ports: [], started_at_ms: 0 }, [], [{ stream: "stdout", text: "<img src=x onerror=alert(1)>" }, { stream: "stderr", text: "second" }]) });
    expect(screen.queryByTestId("pinned-logs")).toBeNull();
    const toggle = screen.getByRole("button", { name: "Logs" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const logs = screen.getByTestId("pinned-logs");
    expect(logs.textContent).toBe("<img src=x onerror=alert(1)>\nsecond");
    expect(logs.querySelector("img")).toBeNull();
  });

  it("lists several pinned cells", () => {
    setup([shortcut, background]);
    const items = screen.getAllByTestId("pinned-item");
    expect(items).toHaveLength(2);
    expect(within(items[1]).getByTestId("pinned-status")).toBeTruthy();
  });
});

describe("CellPinControl", () => {
  it("pins in shortcut mode by default and unpins from the same button", () => {
    const onChange = vi.fn();
    render(<CellPinControl pin={null} running={false} onChange={onChange} />);
    expect(screen.queryByTestId("cell-pin-mode")).toBeNull();
    fireEvent.click(screen.getByTestId("cell-pin-toggle"));
    expect(onChange).toHaveBeenCalledWith("shortcut");
    cleanup();
    render(<CellPinControl pin="background" running={false} onChange={onChange} />);
    fireEvent.click(screen.getByTestId("cell-pin-toggle"));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("switches mode and marks the current one", () => {
    const onChange = vi.fn();
    render(<CellPinControl pin="shortcut" running={false} onChange={onChange} />);
    expect(screen.getByTestId("cell-pin-mode-shortcut").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("cell-pin-mode-shortcut"));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("cell-pin-mode-background"));
    expect(onChange).toHaveBeenCalledWith("background");
  });

  it("offers no background mode for SQL and is locked while the cell runs", () => {
    render(<CellPinControl pin="shortcut" running={false} allowBackground={false} onChange={() => {}} />);
    expect(screen.queryByTestId("cell-pin-mode-background")).toBeNull();
    cleanup();
    render(<CellPinControl pin="shortcut" running onChange={() => {}} />);
    expect((screen.getByTestId("cell-pin-toggle") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("PinnedBar for TypeScript and Go cells", () => {
  const ts: PinnedBarItem = { cellId: "t", pin: "background", language: "ts", preview: "Deno.serve(handler)" };
  const go: PinnedBarItem = { cellId: "g", pin: "background", language: "go", preview: "http.ListenAndServe" };

  it("shows the language badge and the port of a running TypeScript server", () => {
    setup([ts], { t: running([8000]) });
    expect(screen.getByTestId("pinned-language").textContent).toBe("TypeScript");
    expect(screen.getByTestId("pinned-status").textContent).toBe("Running");
    expect(screen.getByTestId("pinned-port").textContent).toBe("localhost:8000");
  });

  it("follows a Go task from Building to Running", () => {
    const view = (snapshot: TaskSnapshot) => (
      <TransportProvider transport={mockTransport}>
        <PinnedBar items={[go]} tasks={{ g: snapshot }} onRun={vi.fn()} onJump={vi.fn()} onStart={vi.fn()} onStop={vi.fn()} onRestart={vi.fn()} />
      </TransportProvider>
    );
    const { rerender } = render(view(task({ state: "building" })));
    expect(screen.getByTestId("pinned-language").textContent).toBe("Go");
    expect(screen.getByTestId("pinned-status").textContent).toBe("Building");
    expect(screen.queryByTestId("pinned-port")).toBeNull();
    rerender(view(running([8080])));
    expect(screen.getByTestId("pinned-status").textContent).toBe("Running");
    expect(screen.getByTestId("pinned-port").textContent).toBe("localhost:8080");
  });

  it("offers Run, not task controls, for a shortcut Go cell", () => {
    setup([{ ...go, pin: "shortcut" }]);
    expect(screen.getByTestId("pinned-run")).toBeTruthy();
    expect(screen.queryByTestId("pinned-status")).toBeNull();
  });
});
