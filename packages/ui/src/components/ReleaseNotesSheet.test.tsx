// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "../i18n";
import type { Locale } from "../ports";
import { ReleaseNotesSheet } from "./ReleaseNotesSheet";

afterEach(cleanup);

const show = (locale: Locale) =>
  render(
    <I18nProvider locale={locale}>
      <ReleaseNotesSheet open onOpenChange={() => {}} />
    </I18nProvider>,
  );

const trigger = (version: string) => within(screen.getByTestId(`release-${version}`)).getByRole("button");

describe("ReleaseNotesSheet", () => {
  it("opens the newest release and lets an older one expand and collapse", () => {
    show("en");
    expect(trigger("0.2.0").getAttribute("aria-expanded")).toBe("true");
    expect(trigger("0.2.0").textContent).toContain("Latest");
    const beta = trigger("0.1.0-beta.1");
    expect(beta.getAttribute("aria-expanded")).toBe("false");
    expect(beta.textContent).toContain("Beta");
    fireEvent.click(beta);
    expect(beta.getAttribute("aria-expanded")).toBe("true");
    expect(trigger("0.2.0").getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(beta);
    expect(beta.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows the notes in the interface language", () => {
    show("fr");
    expect(screen.getByRole("heading", { name: "Notes de version" })).toBeTruthy();
    expect(trigger("0.2.0").textContent).toContain("Actuelle");
    expect(trigger("0.1.0-beta.1").textContent).toContain("Bêta");
    expect(screen.getByText("Nouveautés", { selector: "h3" })).toBeTruthy();
  });
});
