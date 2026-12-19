// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const GO_MISSING: DoctorCheck[] = [
  { id: "go_toolchain", title: "Go", detail: "", badge: "", severity: "warning", language: "go", fix_steps: ["go-install"] },
  { id: "gonb_kernel", title: "gonb", detail: "", badge: "", severity: "warning", language: "go", fix_steps: ["gonb-install"] },
];

const show = ({
  list = statuses("ready", "ready"),
  checks = [] as DoctorCheck[],
  setupRun = IDLE,
  locale = "en" as Locale,
  picked = "/Users/me/work" as string | null,
  changed = null as { path: string; empty: boolean } | null,
} = {}) => {
  const props = {
    onCheck: vi.fn(),
    onSetUp: vi.fn(),
    onOpenDoctor: vi.fn(),
    onUpdatePrefs: vi.fn(),
    onChangeFolder: vi.fn(async () => changed),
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

  it("lists four chapters and jumps to the one clicked, with a still card while no clip is bundled", () => {
    show();
    goTo(2);
    const list = screen.getByRole("button", { name: /side by side in one \.md file/ }).closest("ol") as HTMLElement;
    expect(within(list).getAllByRole("button")).toHaveLength(4);
    expect(document.querySelector("video")).toBeNull();
    const git = within(list).getByRole("button", { name: /Git diffs show only your edits/ });
    fireEvent.click(git);
    expect(git.getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("img", { name: /Git diffs show only your edits/ })).toBeTruthy();
    expect(document.querySelector("[aria-live=polite]")?.textContent).toMatch(/Git diffs show only your edits/);
  });

  it("checks the runtimes live and sets up any missing one without leaving the step", () => {
    const { onCheck, onSetUp } = show({ list: statuses("ready", "ready"), checks: [DENO_MISSING, ...GO_MISSING] });
    goTo(3);
    expect(onCheck).toHaveBeenCalled();
    expect(screen.getAllByText("Not detected")).toHaveLength(2); // TypeScript, Go
    // Go has installer steps: Auto-Configure. This Deno check has none: its command to copy.
    const goRow = screen.getByText("Go").closest("li") as HTMLElement;
    fireEvent.click(within(goRow).getByRole("button", { name: "Auto-Configure" }));
    expect(onSetUp).toHaveBeenCalledWith("go");
    expect(screen.getByRole("button", { name: "Copy install command" }).getAttribute("title")).toBe("brew install deno");
    expect(step()).toBe("3");
    click("Re-check");
    expect(onCheck).toHaveBeenCalledTimes(2);
    click("Next");
    expect(step()).toBe("4");
  });

  it("keeps the French setup button short", () => {
    show({ list: statuses("ready", "missing"), locale: "fr" });
    for (let i = 1; i < 3; i++) click(i === 1 ? "Commencer" : "Suivant");
    expect(screen.getAllByRole("button", { name: "Configurer" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Re-vérifier" })).toBeTruthy();
  });

  it("turns trust off when the new folder is changed to one that already holds files", async () => {
    const { onFinish } = show({ changed: { path: "/Users/me/old", empty: false } });
    goTo(4);
    const trust = screen.getByRole("switch", { name: "Trust this new folder" });
    expect(trust.getAttribute("aria-checked")).toBe("true");
    click("Change…");
    await waitFor(() => expect(trust.getAttribute("aria-checked")).toBe("false"));
    expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
    click("Continue");
    click("Open kernbook");
    expect(onFinish).toHaveBeenCalledWith({ template: "welcome", inWorkspace: false, trust: false });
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
    fireEvent.click(within(screen.getByRole("group", { name: "Color theme" })).getByRole("button", { name: "Warm Paper" }));
    expect(onUpdatePrefs).toHaveBeenCalledWith({ themePreset: "warm-paper" });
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
    click("Continue");
    click("Open kernbook");
    expect(onFinish).toHaveBeenCalledWith({ template: "welcome", inWorkspace: false, trust: true });
  });
});
