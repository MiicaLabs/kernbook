// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import type { ExecutionEvent, PinMode } from "../ports";
import { CodeCell } from "./CodeCell";

afterEach(cleanup);
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:mock/1");
  URL.revokeObjectURL = vi.fn();
});

const mount = (over: { pin?: PinMode | null; stop?: () => Promise<void>; events?: ExecutionEvent[]; trusted?: boolean }) => {
  const onChangePin = vi.fn();
  const stopBackgroundTask = vi.fn(over.stop ?? (async () => {}));
  const executeCell = vi.fn(async (_k: string, _c: string, on: (e: ExecutionEvent) => void) => {
    over.events?.forEach(on);
  });
  render(
    <TransportProvider transport={{ ...mockTransport, stopBackgroundTask, executeCell }}>
      <CodeCell
        index={1}
        notebookPath="/nb/a.md"
        cellIndex={0}
        cell={{ id: "c1", language: "python", code: "serve()" }}
        focused
        trusted={over.trusted ?? true}
        pin={over.pin ?? null}
        dragHandle={<span data-testid="drag">grip</span>}
        onFocus={() => {}}
        onChangeCode={() => {}}
        onChangeLanguage={() => {}}
        onChangePin={onChangePin}
        onDelete={() => {}}
      />
    </TransportProvider>,
  );
  return { onChangePin, stopBackgroundTask, executeCell };
};

describe("CodeCell pinning", () => {
  it("renders the drag handle and pins in shortcut mode", () => {
    const { onChangePin } = mount({});
    expect(screen.getByTestId("drag")).toBeTruthy();
    fireEvent.click(screen.getByTestId("cell-pin-toggle"));
    expect(onChangePin).toHaveBeenCalledWith("shortcut");
  });

  it("stops a running background task before unpinning", async () => {
    const order: string[] = [];
    const { onChangePin, stopBackgroundTask } = mount({
      pin: "background",
      stop: async () => {
        order.push("stop");
      },
    });
    onChangePin.mockImplementation(() => order.push("unpin"));
    fireEvent.click(screen.getByTestId("cell-pin-toggle"));
    await waitFor(() => expect(onChangePin).toHaveBeenCalledWith(null));
    expect(stopBackgroundTask).toHaveBeenCalledWith({ notebookPath: "/nb/a.md", cellId: "c1" });
    expect(order).toEqual(["stop", "unpin"]);
  });

  it("stops the task when switching a background cell to shortcut mode", async () => {
    const { onChangePin, stopBackgroundTask } = mount({ pin: "background" });
    fireEvent.click(screen.getByTestId("cell-pin-mode-shortcut"));
    await waitFor(() => expect(onChangePin).toHaveBeenCalledWith("shortcut"));
    expect(stopBackgroundTask).toHaveBeenCalledTimes(1);
  });

  it("keeps the pin when the task cannot be stopped", async () => {
    const { onChangePin, stopBackgroundTask } = mount({ pin: "background", stop: () => Promise.reject(new Error("busy")) });
    fireEvent.click(screen.getByTestId("cell-pin-toggle"));
    await waitFor(() => expect(stopBackgroundTask).toHaveBeenCalled());
    await Promise.resolve();
    expect(onChangePin).not.toHaveBeenCalled();
  });

  it("does not stop anything when unpinning a shortcut cell", () => {
    const { onChangePin, stopBackgroundTask } = mount({ pin: "shortcut" });
    fireEvent.click(screen.getByTestId("cell-pin-toggle"));
    expect(stopBackgroundTask).not.toHaveBeenCalled();
    expect(onChangePin).toHaveBeenCalledWith(null);
  });
});

describe("CodeCell rich output", () => {
  it("renders rich_output and display_data events from a run", async () => {
    mount({
      events: [
        { type: "rich_output", mime: "image/png", data: btoa("x"), encoding: "base64", truncated: false, original_bytes: null },
        { type: "display_data", data: { "text/html": "<p>hello</p><script>alert(1)</script>" } },
        { type: "completed", duration_ms: 3 },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Run cell" }));
    expect(await screen.findByTestId("rich-output-image")).toBeTruthy();
    const frame = screen.getByTestId("rich-output-html-frame");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).not.toContain("<script");
  });
});
