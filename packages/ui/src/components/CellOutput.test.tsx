// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CellOutput } from "./CellOutput";

afterEach(cleanup);

const panic = {
  title: "panic: index out of bounds: the len is 0 but the index is 3",
  detail: [
    "stack backtrace:",
    "   0: core::panicking::panic_fmt",
    "   1: ctx::run_user_code_2::{closure#0}",
    "   2: <evcxr::runtime::Runtime>::run_loop",
  ].join("\n"),
};

const show = (error: ComponentProps<typeof CellOutput>["error"]) =>
  render(
    <CellOutput
      index={1}
      running={false}
      durationMs={5}
      stdout={[]}
      stderr={[]}
      result={null}
      table={null}
      error={error}
      onClear={() => {}}
    />,
  );

describe("CellOutput", () => {
  it("opens a Rust panic on the cell's own frame and expands to the full trace", () => {
    show(panic);
    expect(screen.getByRole("status").textContent).toContain("Failed");
    expect(screen.getByText(/ctx::run_user_code_2/)).toBeTruthy();
    expect(screen.queryByText(/panicking::panic_fmt/)).toBeNull();

    const toggle = screen.getByRole("button", { name: /Show full trace \(2 internal frames hidden\)/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);

    expect(screen.getByText(/panicking::panic_fmt/)).toBeTruthy();
    expect(screen.getByText(/Runtime>::run_loop/)).toBeTruthy();
    const collapse = screen.getByRole("button", { name: "Hide internal frames" });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(collapse);
    expect(screen.queryByText(/panicking::panic_fmt/)).toBeNull();
  });

  it("shows no trace control for an error without a backtrace", () => {
    show({ title: "Error: cannot find value `x`", detail: "not found in this scope" });
    expect(screen.queryByRole("button", { name: /full trace/ })).toBeNull();
  });

  it("offers the setup action of an error that has one", () => {
    const onClick = vi.fn();
    show({ title: "Python is not set up", detail: "", setUp: { label: "Configure Python", onClick } });
    fireEvent.click(screen.getByRole("button", { name: "Configure Python" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("labels an interrupted run as Interrupted, not Failed", () => {
    show({ title: "KeyboardInterrupt: ", detail: "", interrupted: true });
    expect(screen.getByRole("status").textContent).toContain("Interrupted");
  });
});
