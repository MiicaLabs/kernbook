// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { I18nProvider } from "../i18n";
import { VirtualizedOutput } from "./VirtualizedOutput";

afterEach(cleanup);

it("labels the filter, copy and expand controls in French", () => {
  render(
    <I18nProvider locale="fr">
      <VirtualizedOutput lines={Array.from({ length: 120 }, (_, i) => `line ${i}`)} />
    </I18nProvider>,
  );
  expect(screen.getByRole("textbox", { name: "Filtrer les lignes de sortie" }).getAttribute("placeholder")).toMatch(/^Filtrer 120 lignes/);
  expect(screen.getByRole("button", { name: "Copier toute la sortie" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Afficher toute la sortie/ })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Expand|Collapse|Filter/);
});
