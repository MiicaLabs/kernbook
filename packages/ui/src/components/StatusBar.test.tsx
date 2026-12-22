// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { StatusBar } from "./StatusBar";

afterEach(cleanup);

const show = (over: Partial<Parameters<typeof StatusBar>[0]> = {}) => {
  const props = {
    notebook: true,
    activeKernel: null as string | null,
    kernelReady: false,
    defaultKernel: "python",
    onChangeKernel: vi.fn(),
    lastRun: null,
    onShowVariables: vi.fn(),
    onShowLogs: vi.fn(),
    ...over,
  };
  render(
    <TransportProvider transport={mockTransport}>
      <StatusBar {...props} />
    </TransportProvider>,
  );
  return props;
};

describe("StatusBar", () => {
  it("opens Variables and Logs and shows the last run", () => {
    const props = show({ lastRun: { at: new Date(2026, 11, 19, 14, 5), ok: false } });
    fireEvent.click(screen.getByRole("button", { name: "Variables" }));
    fireEvent.click(screen.getByRole("button", { name: "Logs" }));
    expect(props.onShowVariables).toHaveBeenCalledOnce();
    expect(props.onShowLogs).toHaveBeenCalledOnce();
    const lastRun = screen.getByTestId("status-last-run").textContent ?? "";
    expect(lastRun.startsWith("✗")).toBe(true);
    expect(lastRun).toContain("05");
  });

  it("shows only the active kernel, and only the release notes without a notebook", () => {
    show();
    expect(screen.getByRole("button", { name: "Notebook kernel" }).textContent).toContain("No kernel");
    cleanup();
    show({ activeKernel: "python3", kernelReady: true });
    expect(screen.getByRole("button", { name: "Notebook kernel" }).textContent).toContain("Python");
    cleanup();
    show({ notebook: false });
    expect(screen.queryByRole("button", { name: "Variables" })).toBeNull();
    expect(screen.getByRole("button", { name: "Release notes" })).toBeTruthy();
  });

  it("names the running kernel after its language: Deno is TypeScript / JavaScript and GoNB is Go, never Rust", () => {
    show({ activeKernel: "deno", kernelReady: true, defaultKernel: "rust" });
    expect(screen.getByRole("button", { name: "Notebook kernel" }).textContent).toContain("TypeScript / JavaScript");
    cleanup();
    show({ activeKernel: "gonb", kernelReady: true, defaultKernel: "rust" });
    expect(screen.getByRole("button", { name: "Notebook kernel" }).textContent).toContain("Go");
    cleanup();
    show({ activeKernel: "python3", kernelReady: true, defaultKernel: "rust" });
    expect(screen.getByRole("button", { name: "Notebook kernel" }).textContent).toContain("Python");
    cleanup();
    show({ activeKernel: "julia-1.10", kernelReady: true, defaultKernel: "rust" });
    const label = screen.getByRole("button", { name: "Notebook kernel" }).textContent ?? "";
    expect(label).toContain("julia-1.10");
    expect(label).not.toContain("Rust");
  });
});
