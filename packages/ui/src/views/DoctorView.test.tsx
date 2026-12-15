// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SetupRun, SetupStep, StepState, useAutoConfigure } from "../hooks/use-auto-configure";
import type { DoctorCheck } from "../ports";
import { DoctorView } from "./DoctorView";

afterEach(cleanup);
const idleRun: SetupRun = { running: false, language: null, steps: [], logs: [], progress: null, outcome: null };
const at = Date.now();
const step = (id: string, state: StepState, owner: string): SetupStep => ({
  id,
  state,
  owner,
  startedAt: state === "pending" ? null : at,
  endedAt: state === "ok" || state === "failed" ? at : null,
});
const idle: ReturnType<typeof useAutoConfigure> = { run: idleRun, start: vi.fn(), cancel: vi.fn() };
const python: DoctorCheck = {
  id: "python",
  title: "Python kernel",
  detail: "No Python kernel (ipykernel) found",
  badge: "Missing",
  severity: "error",
  language: "python",
  remediation_cmd: "python3 -m pip install --user ipykernel",
  fix_steps: ["python-env", "python-register"],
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
const rustSrc: DoctorCheck = {
  id: "rust-src",
  title: "rust-src component",
  detail: "Required for EvCxR & completions",
  badge: "Missing",
  severity: "warning",
  language: "rust",
  requires: "rustc",
  fix_steps: ["rust-src"],
  remediation_cmd: "rustup component add rust-src",
};

const idleWith = (start = vi.fn(), cancel = vi.fn()) => ({ ...idle, start, cancel });
const running = (over: Partial<SetupRun> = {}): SetupRun => ({
  ...idleRun,
  running: true,
  language: "python",
  steps: [
    step("python-env", "running", "python"),
    step("python-register", "pending", "python"),
  ],
  logs: [
    { step: "python-env", stream: "stderr", text: "Using CPython 3.13" },
  ],
  ...over,
});

describe("DoctorView Configure", () => {
  const checks = [missing, rustSrc, python];

  it("groups the checks by language and has no page-wide Auto-Configure", () => {
    render(<DoctorView checks={checks} loading={false} onRerun={() => {}} setup={idle} />);
    const [first, second] = screen.getAllByRole("region");
    expect(first.getAttribute("aria-label")).toBe("Python");
    expect(second.getAttribute("aria-label")).toBe("Rust");
    expect(screen.queryByRole("button", { name: "Auto-Configure" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Configure Python" })).toBeNull();
  });

  it("runs only the steps of the item whose Configure was clicked, owned by that row", () => {
    const start = vi.fn();
    render(<DoctorView checks={checks} loading={false} onRerun={() => {}} setup={idleWith(start)} />);
    fireEvent.click(screen.getByRole("button", { name: "Configure rustc not found" }));
    expect(start).toHaveBeenLastCalledWith([{ owner: "rustc", steps: ["rustup-install"] }]);
    fireEvent.click(screen.getByRole("button", { name: "Configure Python kernel" }));
    expect(start).toHaveBeenLastCalledWith([
      { owner: "python", steps: ["python-env", "python-register"] },
    ]);
    expect(start).toHaveBeenCalledTimes(2);
    // Manual fix stays available next to Configure on every check that has a command.
    expect(screen.getAllByRole("button", { name: "Manual fix" })).toHaveLength(3);
  });

  it("disables Configure with a short reason while the item waits for another", () => {
    const start = vi.fn();
    render(<DoctorView checks={checks} loading={false} onRerun={() => {}} setup={idleWith(start)} />);
    const button = screen.getByRole("button", { name: "Configure rust-src component" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("Requires rustc")).toBeTruthy();
    expect(button.getAttribute("aria-describedby")).toBe("rust-src-requires");
    fireEvent.click(button);
    expect(start).not.toHaveBeenCalled();
  });

  it("offers no Configure for an item that is ready", () => {
    const ready = { ...python, severity: "ok" as const, badge: "Ready", fix_steps: [], remediation_cmd: null };
    render(<DoctorView checks={[ready, missing]} loading={false} onRerun={() => {}} setup={idle} />);
    expect(screen.queryByRole("button", { name: "Configure Python kernel" })).toBeNull();
    expect(screen.getByRole("button", { name: "Configure rustc not found" })).toBeTruthy();
  });

  it("opens the drawer under the row being configured, with Cancel, and nowhere else", () => {
    const cancel = vi.fn();
    render(
      <DoctorView
        checks={checks}
        loading={false}
        onRerun={() => {}}
        setup={{ run: running(), start: vi.fn(), cancel }}
      />,
    );
    const drawers = screen.getAllByRole("group", { name: "Setup progress" });
    expect(drawers).toHaveLength(1);
    const row = drawers[0].parentElement as HTMLElement;
    expect(within(row).getByText("Python kernel")).toBeTruthy();
    expect(within(drawers[0]).getByText("Step 1 of 2")).toBeTruthy();
    expect(within(drawers[0]).getAllByRole("listitem")).toHaveLength(2);
    expect(within(drawers[0]).getByText("Using CPython 3.13", { selector: "p" })).toBeTruthy();
    // One run at a time: every Configure waits for this one.
    for (const name of ["Configure rustc not found", "Configure Python kernel"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.click(within(drawers[0]).getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("shows each item's own steps and log under its own row", () => {
    const rustChecks = [missing, rustSrc, { ...missing, id: "evcxr", title: "evcxr_jupyter", fix_steps: ["evcxr-register"] }];
    const run = running({
      language: "rust",
      steps: [
        step("rustup-install", "ok", "rustc"),
        step("rust-src", "ok", "rust-src"),
        step("evcxr-register", "running", "evcxr"),
      ],
      logs: [
        { step: "rustup-install", stream: "stdout", text: "installed the toolchain" },
        { step: "evcxr-register", stream: "stdout", text: "Registering evcxr_jupyter" },
      ],
    });
    render(
      <DoctorView checks={rustChecks} loading={false} onRerun={() => {}} setup={{ run, start: vi.fn(), cancel: vi.fn() }} />,
    );
    const drawers = screen.getAllByRole("group", { name: "Setup progress" });
    expect(drawers).toHaveLength(3);
    const own = (title: string) => {
      const row = screen.getByText(title).closest("div.flex-wrap") as HTMLElement;
      return within(row).getByRole("group", { name: "Setup progress" });
    };
    expect(within(own("rustc not found")).getAllByRole("listitem")).toHaveLength(1);
    expect(within(own("rustc not found")).getByText("Install the Rust toolchain")).toBeTruthy();
    expect(within(own("rust-src component")).getByText("Add rust-src")).toBeTruthy();
    expect(within(own("evcxr_jupyter")).getByText("Register the Rust kernel")).toBeTruthy();
    expect(within(own("evcxr_jupyter")).getByText("Registering evcxr_jupyter")).toBeTruthy();
    expect(within(own("rustc not found")).queryByText("Registering evcxr_jupyter")).toBeNull();
  });

  it("keeps the drawer open on a failed or cancelled run, and closes it on success", () => {
    const view = (run: SetupRun) => (
      <DoctorView checks={checks} loading={false} onRerun={() => {}} setup={{ run, start: vi.fn(), cancel: vi.fn() }} />
    );
    const stopped = { running: false };
    const failed = [step("python-env", "ok", "python"), step("python-register", "failed", "python")];
    const { rerender } = render(view(running({ ...stopped, steps: failed, outcome: "failed" })));
    expect(screen.getByText("Stopped on an error")).toBeTruthy();
    rerender(view(running({ ...stopped, steps: failed, outcome: "cancelled" })));
    expect(screen.getByText("Cancelled", { selector: "span.font-medium" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    rerender(
      view(running({ ...stopped, steps: [step("python-env", "ok", "python")], outcome: "ok" })),
    );
    expect(screen.queryByRole("group", { name: "Setup progress" })).toBeNull();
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

describe("DoctorView Deno and Go", () => {
  const guidance = (id: string, title: string, language: "typescript" | "go", badge: string): DoctorCheck => ({
    id,
    title,
    detail: `${title} guidance`,
    badge,
    severity: badge === "Verified" ? "ok" : "warning",
    language,
    remediation_cmd: badge === "Verified" ? null : `install-${id}`,
    fix_steps: [],
  });

  it("groups Deno and Go checks under their own headings, with guidance and no Configure button", () => {
    const checks = [
      guidance("deno_runtime", "deno 2.1.0", "typescript", "Missing"),
      guidance("go_toolchain", "go 1.23", "go", "Verified"),
      guidance("gonb_kernel", "gonb", "go", "Missing"),
    ];
    render(<DoctorView checks={checks} loading={false} onRerun={() => {}} setup={idle} />);
    expect(screen.getByRole("region", { name: "TypeScript / JavaScript" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Go" })).toBeTruthy();
    expect(screen.getByText("Verified")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Configure/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Manual fix" })).toHaveLength(2);
  });
});
