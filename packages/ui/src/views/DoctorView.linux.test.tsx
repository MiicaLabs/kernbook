// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { useAutoConfigure } from "../hooks/use-auto-configure";
import type { DoctorCheck } from "../ports";
import { DoctorView } from "./DoctorView";

afterEach(cleanup);
const idle: ReturnType<typeof useAutoConfigure> = {
  run: { running: false, language: null, steps: [], logs: [], progress: null, outcome: null },
  start: vi.fn(),
  cancel: vi.fn(),
};
const secret = (badge: string, severity: DoctorCheck["severity"]): DoctorCheck => ({
  id: "secret_service_status",
  title: "Secret Service",
  detail: "org.freedesktop.secrets",
  badge,
  severity,
});
const linker = (badge: string, severity: DoctorCheck["severity"]): DoctorCheck => ({
  id: "linux_linker_status",
  title: "Linker",
  detail: "default linker",
  badge,
  severity,
});
const show = (checks: DoctorCheck[]) =>
  render(<DoctorView checks={checks} loading={false} onRerun={() => {}} setup={idle} />);

describe("Linux doctor cards", () => {
  it("explains how to enable a keyring when the Secret Service is unavailable", () => {
    show([secret("unavailable", "warning")]);
    const card = screen.getByTestId("doctor-secret_service_status");
    expect(card.textContent).toMatch(/gnome-keyring or kwallet/);
    expect(card.textContent).toMatch(/never falls back to storing secrets in plaintext/);
  });

  it("recommends mold or lld when the linker is ld", () => {
    show([linker("ld", "warning")]);
    expect(screen.getByTestId("doctor-linux_linker_status").textContent).toMatch(/mold or lld/);
  });

  it("shows healthy statuses without advice", () => {
    show([secret("available", "ok"), linker("mold", "ok")]);
    expect(screen.getByTestId("doctor-linker".replace("linker", "linux_linker_status")).textContent).not.toMatch(/Installing/);
    expect(screen.getByText("available")).toBeTruthy();
  });

  it("hides both cards when not applicable", () => {
    show([secret("not_applicable", "ok"), linker("not_applicable", "ok")]);
    expect(screen.queryByTestId("doctor-secret_service_status")).toBeNull();
    expect(screen.queryByTestId("doctor-linux_linker_status")).toBeNull();
    expect(screen.queryByText("not_applicable")).toBeNull();
  });
});
