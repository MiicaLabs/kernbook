// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { CodeCell } from "./CodeCell";

// Records the props CodeMirror receives: a new identity for any of them reconfigures the editor.
const seen: Record<string, unknown>[] = [];
vi.mock("@uiw/react-codemirror", () => ({
  default: (props: Record<string, unknown>) => {
    seen.push(props);
    return null;
  },
}));

afterEach(() => {
  cleanup();
  seen.length = 0;
});

const cell = (code: string) => (
  <TransportProvider transport={mockTransport}>
    <CodeCell
      notebookPath=""
      cellIndex={0}
      cell={{ id: "c1", language: "rust", code }}
      focused
      trusted
      onFocus={() => {}}
      onChangeCode={() => {}}
      onChangeLanguage={() => {}}
      onDelete={() => {}}
    />
  </TransportProvider>
);

it("keeps the editor configuration stable while the user types", () => {
  const { rerender } = render(cell("let a"));
  rerender(cell("let ab"));
  const [first, last] = [seen[0], seen[seen.length - 1]];
  expect(last.value).toBe("let ab");
  expect(last.extensions).toBe(first.extensions);
  expect(last.basicSetup).toBe(first.basicSetup);
  expect(last.onChange).toBe(first.onChange);
});

it("marks the editor as the cell source for Find", () => {
  render(cell("let a"));
  expect(seen[0]["data-cell-source"]).toBe(true);
});
