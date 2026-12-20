// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { I18nProvider } from "../i18n";
import { defaultUserPreferences } from "../lib/preferences";
import type { KernbookTransport, UserPreferences, WorkspaceManifest } from "../ports";
import { SettingsView } from "./SettingsView";

afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true });
});

/** Keeps the preferences in state like the host does, so a control's effect shows in the rest of the view. */
function Harness({
  onUpdate = () => {},
  initial,
  extra,
}: {
  onUpdate?: (patch: Partial<UserPreferences>) => void;
  initial?: Partial<UserPreferences>;
  extra?: Partial<React.ComponentProps<typeof SettingsView>>;
}) {
  const [prefs, setPrefs] = useState<UserPreferences>({ ...defaultUserPreferences("en"), ...initial });
  return (
    <I18nProvider locale={prefs.locale}>
      <SettingsView
        prefs={prefs}
        onUpdate={(patch) => {
          onUpdate(patch);
          setPrefs((p) => ({ ...p, ...patch }));
        }}
        trusted={false}
        onToggleTrust={() => {}}
        defaultFolder="/Users/demo/Documents/Kernbook"
        onChooseFolder={() => {}}
        workspacePath="/Users/demo/notebooks"
        {...extra}
      />
    </I18nProvider>
  );
}

const show = (transport: KernbookTransport = mockTransport, props: React.ComponentProps<typeof Harness> = {}) =>
  render(
    <TransportProvider transport={transport}>
      <Harness {...props} />
    </TransportProvider>,
  );

const go = (section: string) => fireEvent.click(screen.getByTestId(`settings-nav-${section}`));

describe("SettingsView navigation and search", () => {
  it("shows one section at a time and reaches all seven", () => {
    show();
    const sections = ["general", "editor", "shortcuts", "workspace", "git", "security", "about"];
    expect(screen.getAllByRole("button").filter((b) => b.getAttribute("data-testid")?.startsWith("settings-nav-"))).toHaveLength(7);
    for (const id of sections) {
      go(id);
      expect(screen.getByTestId(`settings-section-${id}`)).toBeTruthy();
      expect(screen.getAllByTestId(/^settings-section-/)).toHaveLength(1);
    }
  });

  it("filters live across sections, grouped by section", () => {
    show();
    fireEvent.change(screen.getByTestId("settings-search"), { target: { value: "font" } });
    expect(screen.getByTestId("settings-result-editor")).toBeTruthy();
    expect(screen.queryByTestId("settings-result-about")).toBeNull();
    fireEvent.change(screen.getByTestId("settings-search"), { target: { value: "keychain" } });
    expect(screen.getByTestId("settings-result-security")).toBeTruthy();
    expect(screen.queryByTestId("settings-result-editor")).toBeNull();
    // A shortcut is found by its action.
    fireEvent.change(screen.getByTestId("settings-search"), { target: { value: "command palette" } });
    expect(screen.getByTestId("settings-result-shortcuts")).toBeTruthy();
  });

  it("says so when nothing matches and returns to the section when the search is cleared", () => {
    show();
    fireEvent.change(screen.getByTestId("settings-search"), { target: { value: "zzzz" } });
    expect(screen.getByTestId("settings-empty").textContent).toContain("zzzz");
    fireEvent.change(screen.getByTestId("settings-search"), { target: { value: "" } });
    expect(screen.getByTestId("settings-section-general")).toBeTruthy();
  });

  it("clears the search from its labelled button or Escape and keeps the focus in the field", () => {
    show();
    const search = screen.getByTestId("settings-search");
    expect(screen.queryByTestId("settings-search-clear")).toBeNull();
    fireEvent.change(search, { target: { value: "zzzz" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByTestId("settings-section-general")).toBeTruthy();
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "font" } });
    fireEvent.keyDown(search, { key: "Escape" });
    expect((search as HTMLInputElement).value).toBe("");
  });

  it("puts a muted subtitle under the non-trivial controls", () => {
    show();
    expect(within(screen.getByTestId("setting-theme")).getByText(/Auto follows your system/)).toBeTruthy();
    expect(within(screen.getByTestId("setting-density")).getByText(/Compact tightens/)).toBeTruthy();
  });

  it("reads in French, and the switch is live", () => {
    show();
    fireEvent.click(screen.getByTestId("locale-fr"));
    expect(screen.getByTestId("settings-nav-general").textContent).toContain("Général et apparence");
    expect(screen.getByTestId("settings-search").getAttribute("placeholder")).toBe("Rechercher un réglage…");
    fireEvent.click(screen.getByTestId("locale-en"));
    expect(screen.getByTestId("settings-nav-general").textContent).toContain("General & Appearance");
  });
});

describe("SettingsView appearance", () => {
  it("keeps one tab stop per card group and moves the choice with the arrow keys", async () => {
    const onUpdate = vi.fn();
    show(mockTransport, { onUpdate });
    const auto = screen.getByTestId("theme-mode-auto");
    const checked = auto.getAttribute("aria-checked") === "true";
    expect(auto.tabIndex).toBe(checked ? 0 : -1);
    const current = screen.getAllByRole("radio").find((r) => r.closest("[data-testid=theme-select]") && r.getAttribute("aria-checked") === "true")!;
    act(() => current.focus());
    await act(async () => { fireEvent.keyDown(current, { key: "ArrowLeft" }); });
    expect(document.activeElement?.getAttribute("role")).toBe("radio");
    expect(document.activeElement).not.toBe(current);
    expect(onUpdate).toHaveBeenCalledWith({ themeMode: (document.activeElement as HTMLElement).dataset.testid?.replace("theme-mode-", "") });
  });

  it("offers Auto, Light and Dark cards and reports the choice", () => {
    const onUpdate = vi.fn();
    show(mockTransport, { onUpdate });
    expect(screen.getByTestId("theme-mode-auto").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("theme-mode-dark"));
    expect(onUpdate).toHaveBeenCalledWith({ themeMode: "dark" });
    expect(screen.getByTestId("theme-mode-dark").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("theme-mode-auto").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByTestId("theme-mode-light"));
    expect(onUpdate).toHaveBeenLastCalledWith({ themeMode: "light" });
  });

  it("switches the theme preset, language, density, width, zoom, animations and contrast", () => {
    const onUpdate = vi.fn();
    show(mockTransport, { onUpdate });
    fireEvent.click(screen.getByTestId("theme-preset-warm-paper"));
    fireEvent.click(screen.getByTestId("locale-fr"));
    fireEvent.click(screen.getByTestId("pref-uiDensity-compact"));
    fireEvent.click(screen.getByTestId("pref-uiZoom-110"));
    fireEvent.click(screen.getByTestId("pref-animationsMode-reduced"));
    fireEvent.click(screen.getByTestId("pref-contrastMode-high"));
    fireEvent.click(screen.getByTestId("pref-canvasWidth-full"));
    expect(onUpdate.mock.calls.map(([patch]) => patch)).toEqual([
      { themePreset: "warm-paper" },
      { locale: "fr" },
      { uiDensity: "compact" },
      { uiZoom: 110 },
      { animationsMode: "reduced" },
      { contrastMode: "high" },
      { canvasWidth: "full" },
    ]);
  });
});

describe("SettingsView editor", () => {
  const previews = () => screen.getAllByTestId("code-theme-preview");

  it("shows a light and a dark preview that follow the font, size and line numbers", () => {
    show();
    go("editor");
    expect(previews().map((p) => p.getAttribute("data-polarity"))).toEqual(["light", "dark"]);
    const body = () => screen.getByTestId("code-preview-body-light");
    fireEvent.click(screen.getByTestId("code-font-fira-code"));
    fireEvent.click(screen.getByTestId("code-font-size-15"));
    expect(body().style.fontFamily).toContain("Fira Code");
    expect(body().style.fontSize).toBe("15px");
    expect(screen.queryAllByTestId("preview-line-number")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("toggle-line-numbers"));
    expect(screen.getAllByTestId("preview-line-number").length).toBeGreaterThan(0);
  });

  it("paints the previews with the palette of the chosen theme preset", () => {
    show();
    go("editor");
    const light = () => screen.getByTestId("code-preview-body-light").style.background;
    const quiet = light();
    cleanup();
    show(mockTransport, { initial: { themePreset: "warm-paper" } });
    go("editor");
    expect(light()).not.toBe(quiet);
  });

  it("sanitizes a custom font name before it is saved", () => {
    const onUpdate = vi.fn();
    show(mockTransport, { onUpdate });
    go("editor");
    fireEvent.change(screen.getByTestId("code-font-custom"), { target: { value: "Evil; } body{x:url(//e)}" } });
    const saved = onUpdate.mock.calls.at(-1)?.[0].codeFontFamily as string;
    expect(saved).not.toMatch(/[;{}()]/);
    expect(saved).toBe("Evil bodyxurle");
    expect(screen.getByTestId("code-preview-body-light").style.fontFamily).not.toContain(";");
  });

  it("has no execution counter toggle or [1] label", () => {
    const { container } = show();
    go("editor");
    expect(container.textContent).not.toMatch(/Execution Counters|\[1\]/);
    expect(screen.queryByRole("switch", { name: /counter/i })).toBeNull();
  });

  it("offers the default cell language, Markdown mode, tab size and word wrap", () => {
    const onUpdate = vi.fn();
    show(mockTransport, { onUpdate });
    go("editor");
    fireEvent.click(screen.getByTestId("default-cell-language-python"));
    fireEvent.click(screen.getByTestId("default-markdown-mode-raw"));
    fireEvent.click(screen.getByTestId("tab-size-2"));
    fireEvent.click(screen.getByTestId("toggle-word-wrap"));
    expect(onUpdate.mock.calls.map(([p]) => p)).toEqual([
      { defaultCellLanguage: "python" },
      { defaultMarkdownMode: "raw" },
      { tabSize: 2 },
      { wordWrap: true },
    ]);
  });
});

describe("SettingsView pre-warm", () => {
  it("is on by default and follows what the host reports", async () => {
    show({ ...mockTransport, getPoolState: async () => ({ ...(await mockTransport.getPoolState()), prewarm_enabled: false }) });
    go("editor");
    const toggle = screen.getByTestId("prewarm-toggle");
    expect(screen.getByRole("switch", { name: "Pre-warm Rust kernel on launch" })).toBe(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
  });

  it("sends the choice to the host and goes back when it refuses", async () => {
    const setPrewarmPreference = vi.fn().mockResolvedValue(undefined);
    show({ ...mockTransport, setPrewarmPreference });
    go("editor");
    await act(async () => {});
    fireEvent.click(screen.getByTestId("prewarm-toggle"));
    expect(setPrewarmPreference).toHaveBeenCalledWith(false);
    await waitFor(() => expect(screen.getByTestId("prewarm-toggle").getAttribute("aria-checked")).toBe("false"));
    cleanup();
    show({ ...mockTransport, setPrewarmPreference: () => Promise.reject("no") });
    go("editor");
    fireEvent.click(screen.getByTestId("prewarm-toggle"));
    await waitFor(() => expect(screen.getByTestId("prewarm-toggle").getAttribute("aria-checked")).toBe("true"));
  });
});

describe("SettingsView shortcuts", () => {
  const platform = (value: string) => Object.defineProperty(navigator, "platform", { value, configurable: true });

  it("lists the four categories with ⌘ on macOS", () => {
    show();
    go("shortcuts");
    for (const name of ["Navigation", "Editing", "Execution", "Background Tasks"]) {
      expect(screen.getByRole("heading", { name })).toBeTruthy();
    }
    const row = screen.getByText("Command palette").closest("tr") as HTMLElement;
    expect(Array.from(row.querySelectorAll("kbd")).map((k) => k.textContent)).toEqual(["⌘", "P"]);
  });

  it("uses Ctrl on Linux", () => {
    platform("Linux x86_64");
    show();
    go("shortcuts");
    const row = screen.getByText("Command palette").closest("tr") as HTMLElement;
    expect(Array.from(row.querySelectorAll("kbd")).map((k) => k.textContent)).toEqual(["Ctrl", "P"]);
    const save = screen.getByText("Save As…").closest("tr") as HTMLElement;
    expect(Array.from(save.querySelectorAll("kbd")).map((k) => k.textContent)).toEqual(["Ctrl", "Shift", "S"]);
  });
});

const manifest = (): WorkspaceManifest => ({
  schema_version: 1,
  workspace: { name: "Demo", description: null, default_language: "rust", ignore_paths: ["target"] },
  runtimes: { enabled: ["rust", "sql"] },
  sync: { default_branch: null, auto_fetch: false },
});

describe("SettingsView workspace and storage", () => {
  it("shows the default folder and lets the user change it", () => {
    const onChooseFolder = vi.fn();
    show(mockTransport, { extra: { onChooseFolder } });
    go("workspace");
    expect(screen.getByText("/Users/demo/Documents/Kernbook")).toBeTruthy();
    expect(screen.getByText(/Default folder for standalone notebooks \(outside a workspace\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change…" }));
    expect(onChooseFolder).toHaveBeenCalledOnce();
  });

  it("edits the .kernbook manifest and saves it", async () => {
    const writeWorkspaceManifest = vi.fn().mockResolvedValue({ ok: true, diagnostics: [] });
    show({ ...mockTransport, readWorkspaceManifest: async () => ({ manifest: manifest(), diagnostics: [] }), writeWorkspaceManifest });
    go("workspace");
    const name = await screen.findByTestId("manifest-name");
    fireEvent.change(name, { target: { value: "Renamed" } });
    fireEvent.change(screen.getByTestId("manifest-ignore"), { target: { value: "target\n\n  dist  \n" } });
    fireEvent.click(screen.getByTestId("manifest-save"));
    await waitFor(() => expect(writeWorkspaceManifest).toHaveBeenCalledOnce());
    const saved = writeWorkspaceManifest.mock.calls[0][0] as WorkspaceManifest;
    expect(saved.workspace.name).toBe("Renamed");
    expect(saved.workspace.ignore_paths).toEqual(["target", "dist"]);
    expect(saved.runtimes.enabled).toEqual(["rust", "sql"]);
  });

  it("shows the diagnostics next to the field when the save is refused", async () => {
    const writeWorkspaceManifest = vi.fn().mockResolvedValue({
      ok: false,
      diagnostics: [{ level: "error", field: "workspace.name", message: "Name is too long" }],
    });
    show({ ...mockTransport, readWorkspaceManifest: async () => ({ manifest: manifest(), diagnostics: [] }), writeWorkspaceManifest });
    go("workspace");
    fireEvent.click(await screen.findByTestId("manifest-save"));
    const issue = await screen.findByTestId("manifest-diagnostic");
    expect(issue.textContent).toContain("Name is too long");
    expect(screen.getByTestId("manifest-name").getAttribute("aria-invalid")).toBe("true");
  });

  it("offers to create .kernbook when there is none, and says secrets belong in the keychain", async () => {
    const writeWorkspaceManifest = vi.fn().mockResolvedValue({ ok: true, diagnostics: [] });
    show({ ...mockTransport, writeWorkspaceManifest });
    go("workspace");
    expect(screen.getByText(/use the OS keychain through Secrets/)).toBeTruthy();
    fireEvent.click(await screen.findByTestId("manifest-create"));
    fireEvent.click(screen.getByTestId("manifest-save"));
    await waitFor(() => expect(writeWorkspaceManifest).toHaveBeenCalledOnce());
  });

  it("asks before clearing the output cache, then clears it", async () => {
    const clearOutputCache = vi.fn().mockResolvedValue(2048);
    show({
      ...mockTransport,
      getCacheStats: async () => ({
        output_cache_path: "/cache/outputs.sqlite",
        output_cache_bytes: 4096,
        runtime_caches: [{ label: "Python envs", path: "/cache/py", bytes: 1048576 }],
      }),
      clearOutputCache,
    });
    go("workspace");
    expect(await screen.findByText("/cache/outputs.sqlite")).toBeTruthy();
    expect(screen.getByText("Python envs", { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByTestId("cache-clear-output"));
    expect(clearOutputCache).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId("cache-clear-confirm"));
    await waitFor(() => expect(clearOutputCache).toHaveBeenCalledOnce());
  });
});

describe("SettingsView git", () => {
  it("shows the read-only identity with guidance when it is unset, and sets the pull strategy", async () => {
    const onUpdate = vi.fn();
    show(mockTransport, { onUpdate });
    go("git");
    await waitFor(() => expect(screen.getByTestId("git-identity-help")).toBeTruthy());
    expect(screen.getByTestId("git-user-name").textContent).toBe("Not set");
    fireEvent.click(screen.getByTestId("pull-strategy-rebase"));
    expect(onUpdate).toHaveBeenCalledWith({ gitPullStrategy: "rebase" });
  });

  it("shows the GitHub CLI when it is available", async () => {
    show({
      ...mockTransport,
      githubAuthStatus: async () => ({ connected: true, source: "gh_cli", username: null, oauth_configured: false, gh_available: true, git_user_name: "Ada", git_user_email: "ada@example.com" }),
    });
    go("git");
    await waitFor(() => expect(screen.getByTestId("github-status").textContent).toContain("GitHub CLI (gh) detected"));
    expect(screen.getByTestId("git-user-email").textContent).toBe("ada@example.com");
    expect(screen.getByTestId("device-guidance")).toBeTruthy();
  });
});

describe("SettingsView security", () => {
  it("shows the active workspace, the trust toggle and revokes a trusted folder", async () => {
    const revokeTrustedWorkspace = vi.fn().mockResolvedValue(undefined);
    const onToggleTrust = vi.fn();
    show(
      {
        ...mockTransport,
        listTrustedWorkspaces: vi.fn().mockResolvedValueOnce([{ path: "/Users/demo/notebooks", trusted_at: null }]).mockResolvedValue([]),
        revokeTrustedWorkspace,
      },
      { extra: { onToggleTrust } },
    );
    go("security");
    expect(screen.getByTestId("active-workspace").textContent).toBe("/Users/demo/notebooks");
    expect(screen.getByText(/Deno \(TypeScript and JavaScript\)/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("trust-toggle"));
    expect(onToggleTrust).toHaveBeenCalledWith(true);
    fireEvent.click(await screen.findByTestId("trusted-revoke"));
    await waitFor(() => expect(revokeTrustedWorkspace).toHaveBeenCalledWith("/Users/demo/notebooks"));
    await waitFor(() => expect(screen.queryByTestId("trusted-revoke")).toBeNull());
  });
});

describe("SettingsView about", () => {
  it("shows the version the host reports", async () => {
    show({ ...mockTransport, getAppVersion: async () => "1.4.2" });
    go("about");
    expect(await screen.findByText("1.4.2")).toBeTruthy();
  });

  it("toggles the update check, checks now and opens links through the host", async () => {
    const onUpdate = vi.fn();
    const openExternalUrl = vi.fn().mockResolvedValue(undefined);
    show(
      {
        ...mockTransport,
        openExternalUrl,
        checkForUpdates: async () => ({ status: "update_available", current_version: "0.1.0", latest_version: "0.2.0", release_url: "https://example.com/r", published_at: null }),
      },
      { onUpdate },
    );
    go("about");
    fireEvent.click(screen.getByTestId("toggle-update-check"));
    expect(onUpdate).toHaveBeenCalledWith({ checkForUpdatesOnStartup: false });
    fireEvent.click(screen.getByTestId("check-updates"));
    expect((await screen.findByTestId("update-result")).textContent).toContain("0.2.0");
    expect(screen.getByTestId("update-hint").textContent).toContain("brew upgrade --cask kernbook");
    fireEvent.click(screen.getByTestId("link-release-notes"));
    expect(openExternalUrl).toHaveBeenCalledWith(expect.stringContaining("/releases"));
  });

  it("copies the diagnostic info", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    show();
    go("about");
    fireEvent.click(screen.getByTestId("copy-diagnostic"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("OS: macOS")));
  });
});
