// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { useRustCache } from "../hooks/use-rust-cache";
import type { KernbookTransport } from "../ports";
import { InspectorDrawer, scrollToOutlineItem } from "./InspectorDrawer";

afterEach(cleanup);

const drawer = (props: { activeCellLanguage?: string; cacheBytes: number; onClearCache?: () => void }) => (
  <InspectorDrawer
    trusted
    packages={null}
    width={270}
    onClearCache={() => {}}
    variables={[]}
    variablesLoading={false}
    onRefreshVariables={() => {}}
    outlineItems={[]}
    {...props}
  />
);

describe("Rust cache section", () => {
  it("shows for a Rust cell when the cache holds something", () => {
    render(drawer({ activeCellLanguage: "rust", cacheBytes: 5 * 1024 ** 2 }));
    expect(screen.getByTestId("rust-cache-section").textContent).toContain("Shared EvCxR cache • 5 MB");
    expect(screen.getByTestId("rust-cache-clear")).toBeTruthy();
  });

  it.each(["python", "sql", "javascript", "go", undefined])("is not mounted for a %s cell", (language) => {
    render(drawer({ activeCellLanguage: language, cacheBytes: 5 * 1024 ** 2 }));
    expect(screen.queryByTestId("rust-cache-section")).toBeNull();
    expect(document.body.textContent).not.toMatch(/cache/i);
  });

  it("is not mounted for an empty cache, and never reads 0 B", () => {
    render(drawer({ activeCellLanguage: "rust", cacheBytes: 0 }));
    expect(screen.queryByTestId("rust-cache-section")).toBeNull();
    expect(document.body.textContent).not.toContain("0 B");
  });

  it("calls the clear action", () => {
    const onClearCache = vi.fn();
    render(drawer({ activeCellLanguage: "rust", cacheBytes: 100, onClearCache }));
    fireEvent.click(screen.getByTestId("rust-cache-clear"));
    expect(onClearCache).toHaveBeenCalledOnce();
  });

  it("is gone right after a clear, because the status is read again", async () => {
    let bytes = 4096;
    const transport: KernbookTransport = {
      ...mockTransport,
      getRustCacheStatus: async () => ({ bytes, exists: bytes > 0 }),
      clearRustCache: vi.fn(async () => {
        const freed = bytes;
        bytes = 0;
        return freed;
      }),
    };
    function Harness() {
      const [language, setLanguage] = useState("python");
      const cache = useRustCache(language === "rust");
      return (
        <>
          <button onClick={() => setLanguage("rust")}>focus rust</button>
          {drawer({ activeCellLanguage: language, cacheBytes: cache.bytes, onClearCache: () => void cache.clear() })}
        </>
      );
    }
    render(
      <TransportProvider transport={transport}>
        <Harness />
      </TransportProvider>,
    );
    expect(screen.queryByTestId("rust-cache-section")).toBeNull();
    fireEvent.click(screen.getByText("focus rust"));
    fireEvent.click(await screen.findByTestId("rust-cache-clear"));
    await waitFor(() => expect(screen.queryByTestId("rust-cache-section")).toBeNull());
    expect(transport.clearRustCache).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toContain("0 B");
  });

  it("keeps the section when the host refuses to clear", async () => {
    const transport: KernbookTransport = {
      ...mockTransport,
      getRustCacheStatus: async () => ({ bytes: 4096, exists: true }),
      clearRustCache: async () => Promise.reject("a Rust kernel is running"),
    };
    function Harness() {
      const cache = useRustCache(true);
      return drawer({ activeCellLanguage: "rust", cacheBytes: cache.bytes, onClearCache: () => void cache.clear() });
    }
    render(
      <TransportProvider transport={transport}>
        <Harness />
      </TransportProvider>,
    );
    fireEvent.click(await screen.findByTestId("rust-cache-clear"));
    await waitFor(() => expect(screen.getByTestId("rust-cache-section")).toBeTruthy());
  });
});

describe("Inspector sidebar", () => {
  it("takes its width from the layout", () => {
    render(drawer({ cacheBytes: 0 }));
    expect(screen.getByTestId("sidebar-right").style.width).toBe("270px");
  });
});

describe("outline", () => {
  it("scrolls to a code cell, and to the nth heading of a note", () => {
    document.body.innerHTML = `<div data-cell-id="code1"></div><div data-cell-id="note1"><h1>A</h1><h2>B</h2></div>`;
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.getAttribute("data-cell-id") ?? this.textContent ?? "");
    };
    scrollToOutlineItem("code1");
    scrollToOutlineItem("note1:1");
    expect(scrolled).toEqual(["code1", "B"]);
  });
});

describe("tab bar", () => {
  it("shows each tab as an icon that names itself to screen readers, with a tooltip on hover", async () => {
    render(
      <InspectorDrawer
        trusted
        packages={null}
        history={{ revisions: [], onOpen: () => {} }}
        width={180}
        cacheBytes={0}
        onClearCache={() => {}}
        variables={[]}
        variablesLoading={false}
        onRefreshVariables={() => {}}
        outlineItems={[]}
      />,
    );
    const history = screen.getByRole("tab", { name: "Versions" });
    expect(history.textContent).toBe("");
    expect(history.querySelector("svg")).toBeTruthy();
    fireEvent.focus(history);
    await waitFor(() => expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe("Versions"));
  });
});
