// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { useAutoConfigure } from "../hooks/use-auto-configure";
import type { DoctorCheck } from "../ports";
import { DoctorView } from "./DoctorView";

afterEach(cleanup);

const idle: ReturnType<typeof useAutoConfigure> = {
  run: { running: false, language: null, steps: [], logs: [], outcome: null },
  start: vi.fn(),
  cancel: vi.fn(),
};
const missing: DoctorCheck = {
  id: "rustc",
  title: "rustc not found",
  detail: "Install Rust toolchain via rustup",
  badge: "Missing",
  severity: "error",
  remediation_cmd: "curl --proto '=https' -sSf https://sh.rustup.rs | sh",
};

describe("DoctorView manual fix", () => {
  it("keeps the command out of the row and shows it, copyable, from a button", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<DoctorView checks={[missing]} loading={false} onRerun={() => {}} setup={idle} />);
    expect(screen.queryByText(/sh\.rustup\.rs/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Manual fix" }));
    expect((await screen.findByText(/sh\.rustup\.rs/)).textContent).toBe(missing.remediation_cmd);

    fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
    expect(writeText).toHaveBeenCalledWith(missing.remediation_cmd);
  });

  it("offers no manual fix for a check without a command", () => {
    render(
      <DoctorView
        checks={[{ ...missing, remediation_cmd: null }]}
        loading={false}
        onRerun={() => {}}
        setup={idle}
      />,
    );
    expect(screen.queryByRole("button", { name: "Manual fix" })).toBeNull();
  });
});
