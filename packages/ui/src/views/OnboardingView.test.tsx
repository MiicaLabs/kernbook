// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SetupRun } from "../hooks/use-auto-configure";
import { I18nProvider } from "../i18n";
import type { LanguageState, LanguageStatus } from "../lib/language-status";
import { defaultUserPreferences } from "../lib/preferences";
import type { DoctorCheck, Locale } from "../ports";
import { OnboardingView } from "./OnboardingView";

afterEach(cleanup);

const statuses = (python: LanguageState, rust: LanguageState): LanguageStatus[] => [
  { id: "notes", name: "Notes", state: "ready" },
  { id: "sql", name: "SQL", state: "ready" },
  { id: "python", name: "Python", state: python },
  { id: "rust", name: "Rust", state: rust },
];
const IDLE: SetupRun = { running: false, language: null, steps: [], logs: [], progress: null, outcome: null };
const DENO_MISSING: DoctorCheck = {
  id: "deno_runtime",
  title: "Deno",
  detail: "",
  badge: "",
  severity: "warning",
  language: "typescript",
  remediation_cmd: "brew install deno",
};

const show = ({
  list = statuses("ready", "ready"),
  checks = [] as DoctorCheck[],
  setupRun = IDLE,
  locale = "en" as Locale,
  picked = "/Users/me/work" as string | null,
} = {}) => {
  const props = {
    onCheck: vi.fn(),
    onSetUp: vi.fn(),
    onOpenDoctor: vi.fn(),
    onUpdatePrefs: vi.fn(),
    onChangeFolder: vi.fn(),
    onPickFolder: vi.fn(async () => picked),
    onFinish: vi.fn(),
  };
  render(
    <I18nProvider locale={locale}>
      <OnboardingView
        statuses={list}
        checks={checks}
        checking={false}
        setupRun={setupRun}
        prefs={{ ...defaultUserPreferences("en"), locale }}
        defaultFolder="/Users/me/Documents/Kernbook"
        paletteShortcut="⌘P"
        {...props}
      />
    </I18nProvider>,
  );
  return props;
};
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const step = () => screen.getByRole("progressbar").getAttribute("aria-valuenow");
const goTo = (n: number) => {
  for (let i = 1; i < n; i++) click(i === 1 ? "Get started" : i === 4 ? "Continue" : "Next");
};

describe("OnboardingView", () => {
  it("walks the five steps forward and back, with Back hidden on the first", () => {
    show();
    expect(screen.getByRole("heading", { name: "Plain Markdown notebooks that actually run." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back" }).className).toContain("invisible");
    goTo(5);
    expect(step()).toBe("5");
    expect(screen.getByRole("heading", { name: "Pick a first notebook" })).toBeTruthy();
    click("Back");
    expect(step()).toBe("4");
    expect(screen.getByRole("heading", { name: "Choose a folder and a look" })).toBeTruthy();
  });

  it("switches the language from the EN / FR pill and reads in French", () => {
    const { onUpdatePrefs } = show();
    fireEvent.click(screen.getByRole("button", { name: "FR" }));
    expect(onUpdatePrefs).toHaveBeenCalledWith({ locale: "fr" });
    cleanup();
    show({ locale: "fr" });
    expect(screen.getByRole("heading", { name: "Des carnets en pur Markdown qui s’exécutent vraiment." })).toBeTruthy();
    expect(screen.getByText("Du .md pur sur votre disque. Aucune télémétrie. Aucune IA.")).toBeTruthy();
  });

  it("lists the five beats of the polyglot scene and jumps to the one clicked", () => {
    show();
    goTo(2);
    const beat = screen.getByRole("button", { name: "Your file stays clean, ready for Git." });
    fireEvent.click(beat);
    expect(beat.getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("group", { name: /one Markdown file runs five languages/ })).toBeTruthy();
  });

  it("checks the runtimes live and sets up a missing one without leaving the step", () => {
    const { onCheck, onSetUp } = show({ list: statuses("missing", "ready"), checks: [DENO_MISSING] });
    goTo(3);
    expect(onCheck).toHaveBeenCalled();
    expect(screen.getAllByText("Not detected")).toHaveLength(3); // Python, TypeScript, Go
    click("Auto-Configure");
    expect(onSetUp).toHaveBeenCalledWith("python");
    expect(screen.getByRole("button", { name: "Copy install command" }).getAttribute("title")).toBe("brew install deno");
    expect(step()).toBe("3");
    click("Next");
    expect(step()).toBe("4");
  });

  it("shows why a setup stopped, with its log one click away", () => {
    show({
      list: statuses("ready", "missing"),
      setupRun: { ...IDLE, language: "rust", outcome: "failed", logs: [{ step: "rustup", stream: "stderr", text: "curl: (6) offline" }] },
    });
    goTo(3);
    expect(screen.getByRole("alert").textContent).toContain("Rust setup stopped on an error.");
    click("Show log");
    expect(screen.getByText("curl: (6) offline")).toBeTruthy();
  });

  it("opens an existing folder, changes the theme and finishes with the chosen notebook", async () => {
    const { onPickFolder, onUpdatePrefs, onFinish } = show();
    goTo(4);
    fireEvent.click(screen.getByRole("radio", { name: /Open Existing Folder/ }));
    expect(onPickFolder).toHaveBeenCalled();
    expect(await screen.findByText("/Users/me/work")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("group", { name: "Theme" })).getByRole("button", { name: "Dark" }));
    expect(onUpdatePrefs).toHaveBeenCalledWith({ themeMode: "dark" });
    click("Continue");
    fireEvent.click(screen.getByRole("radio", { name: /Local runbook/ }));
    click("Open kernbook");
    expect(onFinish).toHaveBeenCalledWith({ template: "runbook", inWorkspace: true, trust: true });
  });

  it("keeps the new kernbook folder when the folder dialog is cancelled", async () => {
    const { onFinish } = show({ picked: null });
    goTo(4);
    fireEvent.click(screen.getByRole("radio", { name: /Open Existing Folder/ }));
    await Promise.resolve();
    expect(screen.getByRole("radio", { name: /New kernbook folder/ }).getAttribute("aria-checked")).toBe("true");
    click("Skip for now");
    click("Open kernbook");
    expect(onFinish).toHaveBeenCalledWith({ template: "welcome", inWorkspace: false, trust: true });
  });
});
