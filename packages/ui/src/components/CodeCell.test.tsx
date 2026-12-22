// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { RuntimeMissingError, type MissingRuntime } from "../ports";
import { CodeCell, isInterrupt, kernelNameFor, OUTPUT_LINE_LIMIT, type CellLanguage } from "./CodeCell";

afterEach(cleanup);

const runMissing = async (language: MissingRuntime, onSetUpRuntime?: (l: MissingRuntime) => void) => {
  const transport = { ...mockTransport, executeCell: vi.fn().mockRejectedValue(new RuntimeMissingError(language)) };
  render(
    <TransportProvider transport={transport}>
      <CodeCell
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

const renderCell = (language: CellLanguage, executeCell: typeof mockTransport.executeCell) =>
  render(
    <TransportProvider transport={{ ...mockTransport, executeCell }}>
      <CodeCell
        notebookPath=""
        cellIndex={0}
        cell={{ id: "c1", language, code: "1 + 1" }}
        focused
        trusted
        onFocus={() => {}}
        onChangeCode={() => {}}
        onChangeLanguage={() => {}}
        onDelete={() => {}}
      />
    </TransportProvider>,
  );

describe("TypeScript, JavaScript and Go cells", () => {
  it.each([
    ["ts", "TypeScript", "deno"],
    ["js", "JavaScript", "deno"],
    ["go", "Go", "gonb"],
    ["python", "Python", "python3"],
    ["rust", "Rust", "rust"],
    ["sql", "SQL", "sql"],
  ] as const)("shows the %s badge and runs it on the %s kernel", async (language, label, kernel) => {
    const executeCell = vi.fn().mockResolvedValue(undefined);
    renderCell(language, executeCell);
    expect(screen.getByRole("button", { name: new RegExp(`^${label}$`) })).toBeTruthy();
    expect(screen.getByTestId("code-cell").dataset.language).toBe(language);
    expect(kernelNameFor(language)).toBe(kernel);
    fireEvent.click(screen.getByTestId("cell-run"));
    await waitFor(() => expect(executeCell.mock.calls[0][0]).toBe(kernel));
  });

  it("lists the new languages in the language menu", async () => {
    renderCell("rust", vi.fn());
    fireEvent.click(screen.getByRole("button", { name: /^Rust/ }));
    for (const name of [/^TypeScript$/, /^JavaScript$/, /^Go$/]) {
      expect(await screen.findByRole("menuitem", { name })).toBeTruthy();
    }
  });

  it("recognizes the interrupts of every kernel", () => {
    expect(isInterrupt("KeyboardInterrupt", "")).toBe(true);
    expect(isInterrupt("ERROR", "signal: interrupt")).toBe(true);
    expect(isInterrupt("ERROR", "signal: interrupt (exit status 2)")).toBe(true);
    expect(isInterrupt("ERROR", "undefined: x")).toBe(false);
  });

  it("labels a Go run ended by signal: interrupt as Interrupted", async () => {
    const executeCell = vi.fn(async (_k: string, _c: string, onEvent: (e: never) => void) => {
      onEvent({ type: "error", ename: "ERROR", evalue: "signal: interrupt", traceback: [] } as never);
    });
    renderCell("go", executeCell as never);
    fireEvent.click(screen.getByTestId("cell-run"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Interrupted"));
  });

  it("strips ANSI colors from a Deno result", async () => {
    const executeCell = vi.fn(async (_k: string, _c: string, onEvent: (e: never) => void) => {
      onEvent({ type: "execute_result", execution_count: 1, data: { "text/plain": "\u001b[33m42\u001b[39m" } } as never);
      onEvent({ type: "completed", duration_ms: 3 } as never);
    });
    renderCell("ts", executeCell as never);
    fireEvent.click(screen.getByTestId("cell-run"));
    const output = await screen.findByTestId("cell-output");
    await waitFor(() => expect(output.textContent).toContain("42"));
    expect(output.textContent).not.toContain("\u001b");
    expect(output.textContent).not.toContain("[33m");
  });

  it("ends a Deno run stopped by the user without output as Interrupted, not running", async () => {
    let finish: () => void = () => {};
    const executeCell = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    renderCell("js", executeCell as never);
    fireEvent.click(screen.getByTestId("cell-run"));
    fireEvent.click(await screen.findByRole("button", { name: /Stop/ }));
    finish();
    await waitFor(() => expect(screen.queryByText(/Running…/)).toBeNull());
    expect(screen.getByRole("status").textContent).toContain("Interrupted");
  });
});

describe("cell gutter", () => {
  it("shows no execution counter, before or after a run, and a calm duration once it ran", async () => {
    render(
      <TransportProvider transport={mockTransport}>
        <CodeCell
          notebookPath=""
          cellIndex={0}
          cell={{ id: "c1", language: "rust", code: "1 + 1" }}
          focused
          trusted
          onFocus={() => {}}
          onChangeCode={() => {}}
          onChangeLanguage={() => {}}
          onDelete={() => {}}
        />
      </TransportProvider>,
    );
    expect(screen.queryByTestId("cell-output")).toBeNull();
    expect(document.body.textContent).not.toMatch(/\[\d+\]/);
    fireEvent.click(screen.getByRole("button", { name: "Run cell" }));
    const output = await screen.findByTestId("cell-output");
    await waitFor(() => expect(output.textContent).toMatch(/✓ 0.14 s/));
    expect(document.body.textContent).not.toMatch(/\[\d+\]/);
  });
});

describe("endless output", () => {
  it("keeps only the latest lines past the limit", async () => {
    const executeCell = vi.fn(async (_kernel: string, _code: string, onEvent: (ev: never) => void) => {
      const chunk = (text: string) => onEvent({ type: "stream", stream: "stdout", text } as never);
      chunk(`${Array.from({ length: OUTPUT_LINE_LIMIT }, (_, i) => `line ${i}`).join("\n")}\n`);
      chunk("last\n");
    });
    renderCell("python", executeCell as unknown as typeof mockTransport.executeCell);
    fireEvent.click(screen.getByTestId("cell-run"));
    const total = OUTPUT_LINE_LIMIT.toLocaleString();
    await screen.findByText(`${total} / ${total}`);
  });
});

describe("error styling", () => {
  it("shows the error in the output panel without painting a left border on the cell", async () => {
    const executeCell = vi.fn(async (_kernel: string, _code: string, onEvent: (event: never) => void) => {
      onEvent({ type: "error", ename: "RuntimeError", evalue: "boom", traceback: [] } as never);
    });
    const { container } = renderCell("python", executeCell as unknown as typeof mockTransport.executeCell);
    fireEvent.click(screen.getByTestId("cell-run"));
    const output = await screen.findByTestId("cell-output");
    await waitFor(() => expect(output.textContent).toContain("RuntimeError: boom"));
    const article = container.querySelector("article") as HTMLElement;
    expect(article.getAttribute("style")).toBeNull();
    expect(article.style.borderLeft).toBe("");
  });
});
