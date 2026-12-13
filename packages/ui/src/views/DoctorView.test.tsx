// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { useAutoConfigure } from "../hooks/use-auto-configure";
import type { DoctorCheck } from "../ports";
import { DoctorView } from "./DoctorView";

afterEach(cleanup);
// jsdom has no layout, so the log panel's scroll-to-end has nothing to call.
Element.prototype.scrollIntoView = vi.fn();

const idle: ReturnType<typeof useAutoConfigure> = {
  run: { running: false, language: null, steps: [], logs: [], outcome: null },
  start: vi.fn(),
  cancel: vi.fn(),
};
const python: DoctorCheck = {
  id: "python",
  title: "Python kernel",
  detail: "No Python kernel (ipykernel) found",
  badge: "Missing",
  severity: "error",
  language: "python",
  remediation_cmd: "python3 -m pip install --user ipykernel",
  fix_steps: ["uv-install", "python-env", "python-register"],
};
const missing: DoctorCheck = {
  language: "rust",
  fix_steps: ["rustup-install"],
  id: "rustc",
  title: "rustc not found",
  detail: "Install Rust toolchain via rustup",
  badge: "Missing",
  severity: "error",
  remediation_cmd: "curl --proto '=https' -sSf https://sh.rustup.rs | sh",
};

const idleWith = (start = vi.fn(), cancel = vi.fn()) => ({ ...idle, start, cancel });

describe("DoctorView Configure", () => {
  const checks = [missing, python];

  it("groups the checks by language and configures only the language asked", () => {
    const start = vi.fn();
    render(<DoctorView checks={checks} loading={false} onRerun={() => {}} setup={idleWith(start)} />);
    const [first, second] = screen.getAllByRole("region");
    expect(first.getAttribute("aria-label")).toBe("Python");
    expect(second.getAttribute("aria-label")).toBe("Rust");

    fireEvent.click(screen.getByRole("button", { name: "Configure Python" }));
    expect(start).toHaveBeenLastCalledWith(["uv-install", "python-env", "python-register"]);
    fireEvent.click(screen.getByRole("button", { name: "Configure Rust" }));
    expect(start).toHaveBeenLastCalledWith(["rustup-install"]);
  });

  it("keeps the global Auto-Configure and a Configure on each check", () => {
    const start = vi.fn();
    render(<DoctorView checks={checks} loading={false} onRerun={() => {}} setup={idleWith(start)} />);
    fireEvent.click(screen.getByRole("button", { name: "Auto-Configure" }));
    expect(start).toHaveBeenLastCalledWith(["rustup-install", "uv-install", "python-env", "python-register"]);
    fireEvent.click(screen.getByRole("button", { name: "Configure rustc not found" }));
    expect(start).toHaveBeenLastCalledWith(["rustup-install"]);
    // Manual fix stays available next to Configure on every check that has a command.
    expect(screen.getAllByRole("button", { name: "Manual fix" })).toHaveLength(2);
  });

  it("offers no Configure for a language that is ready", () => {
    const ready = { ...python, severity: "ok" as const, badge: "Ready", fix_steps: [], remediation_cmd: null };
    render(<DoctorView checks={[ready, missing]} loading={false} onRerun={() => {}} setup={idle} />);
    expect(screen.queryByRole("button", { name: "Configure Python" })).toBeNull();
    expect(screen.getByRole("button", { name: "Configure Rust" })).toBeTruthy();
  });

  it("shows the steps and the live log of the run in progress, with Cancel", () => {
    const cancel = vi.fn();
    const running = {
      running: true,
      language: "python" as const,
      steps: [
        { id: "uv-install", state: "ok" as const },
        { id: "python-env", state: "running" as const },
        { id: "python-register", state: "pending" as const },
      ],
      logs: [
        { stream: "stdout" as const, text: "SHA-256 verified: abc" },
        { stream: "stderr" as const, text: "Using CPython 3.13" },
      ],
      outcome: null,
    };
    render(
      <DoctorView
        checks={checks}
        loading={false}
        onRerun={() => {}}
        setup={{ run: running, start: vi.fn(), cancel }}
      />,
    );
    expect(screen.getByText("Configuring Python")).toBeTruthy();
    expect(screen.getByText("Download uv")).toBeTruthy();
    expect(screen.getByText("Create the Python environment")).toBeTruthy();
    expect(screen.getByText("SHA-256 verified: abc")).toBeTruthy();
    expect(screen.getByText("Using CPython 3.13")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Configure Python" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledOnce();
  });
});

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
