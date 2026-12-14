// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { RuntimeMissingError, type MissingRuntime } from "../ports";
import { CodeCell } from "./CodeCell";

afterEach(cleanup);

const runMissing = async (language: MissingRuntime, onSetUpRuntime?: (l: MissingRuntime) => void) => {
  const transport = { ...mockTransport, executeCell: vi.fn().mockRejectedValue(new RuntimeMissingError(language)) };
  render(
    <TransportProvider transport={transport}>
      <CodeCell
        index={1}
        notebookPath=""
        cellIndex={0}
        cell={{ id: "c1", language, code: "1 + 1" }}
        focused
        trusted
        onFocus={() => {}}
        onSetUpRuntime={onSetUpRuntime}
        onChangeCode={() => {}}
        onChangeLanguage={() => {}}
        onDelete={() => {}}
      />
    </TransportProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Run cell" }));
  await screen.findByRole("status");
};

describe("running a cell without its runtime", () => {
  it("says the language is not set up and starts its setup from a button", async () => {
    const onSetUpRuntime = vi.fn();
    await runMissing("python", onSetUpRuntime);
    await waitFor(() => expect(screen.getByText("Python is not set up on this machine yet.")).toBeTruthy());
    expect(document.body.textContent).not.toMatch(/Jupyter|kernels folder|EvCxR|Execution failed/i);
    fireEvent.click(screen.getByRole("button", { name: "Configure Python" }));
    expect(onSetUpRuntime).toHaveBeenCalledWith("python");
  });

  it("names Rust for a Rust cell", async () => {
    await runMissing("rust", vi.fn());
    expect(await screen.findByRole("button", { name: "Configure Rust" })).toBeTruthy();
  });

  it("shows the message without a button when the host cannot set the language up", async () => {
    await runMissing("rust");
    await screen.findByText("Rust is not set up on this machine yet.");
    expect(screen.queryByRole("button", { name: /^Configure/ })).toBeNull();
  });
});

describe("e2e hooks", () => {
  it("marks the cell with its language, its run button and its output", async () => {
    render(
      <TransportProvider transport={mockTransport}>
        <CodeCell
          index={1}
          notebookPath=""
          cellIndex={0}
          cell={{ id: "c1", language: "sql", code: "select 1" }}
          focused
          trusted
          onFocus={() => {}}
          onChangeCode={() => {}}
          onChangeLanguage={() => {}}
          onDelete={() => {}}
        />
      </TransportProvider>,
    );
    expect(screen.getByTestId("code-cell").dataset.language).toBe("sql");
    expect(screen.queryByTestId("cell-output")).toBeNull();
    fireEvent.click(screen.getByTestId("cell-run"));
    const output = await screen.findByTestId("cell-output");
    await waitFor(() => expect(output.textContent).toContain("EMEA"));
  });
});
