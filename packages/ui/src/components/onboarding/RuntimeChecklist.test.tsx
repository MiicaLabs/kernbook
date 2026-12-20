// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SetupRun } from "../../hooks/use-auto-configure";
import type { LanguageStatus } from "../../lib/language-status";
import type { DoctorCheck } from "../../ports";
import { RuntimeChecklist } from "./RuntimeChecklist";

afterEach(cleanup);

const idle: SetupRun = { running: false, language: null, steps: [], logs: [], progress: null, outcome: null };
const status = (id: LanguageStatus["id"], state: LanguageStatus["state"]): LanguageStatus => ({ id, name: id, state });
const ok = (id: string): DoctorCheck => ({ id, title: id, detail: "", badge: "", severity: "ok" });

const allReady = [status("rust", "ready"), status("python", "ready"), status("sql", "ready")];
const readyChecks = [ok("deno_runtime"), ok("go_toolchain"), ok("gonb_kernel")];

const renderList = (statuses: LanguageStatus[], checks: DoctorCheck[], setupRun = idle) =>
  render(
    <RuntimeChecklist
      statuses={statuses}
      checks={checks}
      checking={false}
      setupRun={setupRun}
      onCheck={vi.fn()}
      onSetUp={vi.fn()}
      onOpenDoctor={vi.fn()}
      pendingOnly
      title="Set up"
    />,
  );

describe("RuntimeChecklist with pendingOnly", () => {
  it("lists only the runtimes that are not ready, under the title", () => {
    renderList([status("rust", "missing"), ...allReady.slice(1)], readyChecks.slice(0, 1));
    expect(screen.getByRole("heading", { name: "Set up" })).toBeTruthy();
    expect(screen.getByText("Rust")).toBeTruthy();
    expect(screen.getByText("Go")).toBeTruthy();
    expect(screen.queryByText("Python")).toBeNull();
    expect(screen.queryByText("SQL")).toBeNull();
    expect(screen.queryByText(/TypeScript/)).toBeNull();
  });

  it("renders nothing once every runtime is ready", () => {
    const { container } = renderList(allReady, readyChecks);
    expect(container.firstChild).toBeNull();
  });

  it("keeps a row while its setup runs", () => {
    renderList(allReady, readyChecks, { ...idle, running: true, language: "go" });
    expect(screen.getByText("Go")).toBeTruthy();
    expect(screen.getByText("Configuring…")).toBeTruthy();
  });
});
