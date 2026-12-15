// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../../context/transport-context";
import { RichOutput, richFromDisplayData, type RichOutputEvent } from "./RichOutput";
import { sanitizeHtml } from "./sanitizeHtml";

const out = (over: Partial<RichOutputEvent>): RichOutputEvent => ({
  type: "rich_output",
  mime: "text/html",
  data: "",
  encoding: "utf8",
  truncated: false,
  original_bytes: null,
  ...over,
});

const created: Blob[] = [];
const revoke = vi.fn();

beforeEach(() => {
  created.length = 0;
  revoke.mockClear();
  URL.createObjectURL = vi.fn((blob: Blob) => {
    created.push(blob);
    return `blob:mock/${created.length}`;
  });
  URL.revokeObjectURL = revoke;
  // jsdom lays nothing out; the virtualizer reads these to size its window.
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, value: 360 });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: 800 });
});
afterEach(cleanup);

const show = (output: RichOutputEvent, trusted = true, openExternalUrl = vi.fn().mockResolvedValue(undefined)) => {
  render(
    <TransportProvider transport={{ ...mockTransport, openExternalUrl }}>
      <RichOutput output={output} trusted={trusted} />
    </TransportProvider>,
  );
  return openExternalUrl;
};

const srcdocOf = () => (screen.getByTestId("rich-output-html-frame") as HTMLIFrameElement).getAttribute("srcdoc") ?? "";

describe("html output", () => {
  const attacks: [string, string][] = [
    ["script tag", `<p>hi</p><script>window.__TAURI_INTERNALS__.invoke("x")</script>`],
    ["onerror handler", `<img src="x" onerror="alert(1)">`],
    ["svg onload", `<svg onload="alert(1)"><circle r="1"/></svg>`],
    ["foreignObject", `<svg><foreignObject><iframe src="https://evil.test"></iframe></foreignObject></svg>`],
    ["javascript: link", `<a href="javascript:alert(1)">x</a>`],
    ["vbscript: link", `<a href="vbscript:msgbox(1)">x</a>`],
    ["data:text/html link", `<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>`],
    ["file: link", `<a href="file:///etc/passwd">x</a>`],
    ["file: image", `<img src="file:///etc/passwd">`],
    ["tracking pixel", `<img src="https://tracker.test/p.gif?u=1">`],
    ["protocol-relative image", `<img src="//tracker.test/p.gif">`],
    ["nested iframe", `<iframe src="https://evil.test"></iframe>`],
    ["object and embed", `<object data="x.swf"></object><embed src="x.swf">`],
    ["form", `<form action="https://evil.test"><input name="a"><button>go</button></form>`],
    ["base", `<base href="https://evil.test/">`],
    ["meta refresh", `<meta http-equiv="refresh" content="0;url=https://evil.test">`],
    ["link stylesheet", `<link rel="stylesheet" href="https://evil.test/a.css">`],
    ["global style", `<style>body{background:url(https://evil.test/a.png)}</style>`],
    ["css url in style attribute", `<div style="background:url(https://evil.test/a.png)">x</div>`],
    ["css import in style attribute", `<div style="@import 'https://evil.test/a.css'">x</div>`],
    ["mutation xss via noscript", `<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>`],
    ["mutation xss via math", `<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>`],
  ];

  it.each(attacks)("sanitizes %s", (_name, payload) => {
    const { html } = sanitizeHtml(payload);
    expect(html).not.toMatch(/<script|<iframe|<object|<embed|<form|<base|<meta|<link|<style|<svg|<foreignobject|<noscript/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:|vbscript:|file:|data:text|https?:\/\/(?:tracker|evil)|\/\/tracker|url\s*\(|@import/i);
  });

  it("renders sanitized output in an iframe with an empty sandbox and no script", () => {
    show(out({ data: `<b>bold</b><script>alert(1)</script><img src="https://tracker.test/p.gif" onerror="x()">` }));
    const frame = screen.getByTestId("rich-output-html-frame");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.hasAttribute("allow-scripts")).toBe(false);
    const doc = srcdocOf();
    expect(doc).toContain("<b>bold</b>");
    expect(doc).not.toMatch(/<script|onerror|tracker\.test/i);
    expect(doc).toContain(`default-src 'none'`);
  });

  it("keeps an inline data image and a pandas-like table", () => {
    const { html } = sanitizeHtml(
      `<table class="dataframe"><thead><tr style="text-align: right;"><th>a</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>` +
        `<img alt="dot" src="data:image/png;base64,iVBORw0KGgo=">`,
    );
    expect(html).toContain("<table");
    expect(html).toContain("text-align: right");
    expect(html).toContain("data:image/png;base64,iVBORw0KGgo=");
  });

  it("drops data images that are not raster images", () => {
    expect(sanitizeHtml(`<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">`).html).not.toContain("data:");
  });

  it("opens only http(s) links, through the host opener", () => {
    const openExternalUrl = show(
      out({ data: `<a href="https://example.test/doc">doc</a><a href="javascript:alert(1)">bad</a><a href="file:///x">file</a>` }),
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(openExternalUrl).toHaveBeenCalledWith("https://example.test/doc");
    expect(srcdocOf()).not.toMatch(/javascript:|file:/i);
  });

  it("hides cached html in an untrusted workspace until previewed, still sanitized and sandboxed", () => {
    show(out({ data: `<p>cached</p><script>alert(1)</script>` }), false);
    expect(screen.queryByTestId("rich-output-html-frame")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preview sanitized HTML" }));
    const frame = screen.getByTestId("rich-output-html-frame");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(srcdocOf()).toContain("<p>cached</p>");
    expect(srcdocOf()).not.toContain("<script");
  });
});

describe("svg and raster output", () => {
  it("shows svg through an img on a blob url, never inline", () => {
    const evil = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><foreignObject><iframe/></foreignObject></svg>`;
    const { container } = render(<RichOutput output={out({ mime: "image/svg+xml", data: evil })} trusted />);
    const img = screen.getByTestId("rich-output-svg");
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("src")).toMatch(/^blob:/);
    expect(created[0].type).toBe("image/svg+xml");
    expect(container.querySelector("svg:not(.lucide), script, foreignObject, iframe")).toBeNull();
  });

  it("decodes a base64 png into a blob and revokes the url on unmount", () => {
    const { unmount } = render(<RichOutput output={out({ mime: "image/png", encoding: "base64", data: btoa("png-bytes") })} trusted />);
    expect(screen.getByTestId("rich-output-image").getAttribute("src")).toBe("blob:mock/1");
    expect(created[0].type).toBe("image/png");
    expect(created[0].size).toBe("png-bytes".length);
    unmount();
    expect(revoke).toHaveBeenCalledWith("blob:mock/1");
  });

  it("toggles between fit and actual size", () => {
    render(<RichOutput output={out({ mime: "image/jpeg", encoding: "base64", data: btoa("x") })} trusted />);
    const toggle = screen.getByRole("button", { name: "Actual size" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Fit to width" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("refuses a raster image sent as text and invalid base64", () => {
    render(<RichOutput output={out({ mime: "image/png", encoding: "utf8", data: "<html>" })} trusted />);
    expect(screen.queryByTestId("rich-output-image")).toBeNull();
    cleanup();
    render(<RichOutput output={out({ mime: "image/png", encoding: "base64", data: "%%%not base64%%%" })} trusted />);
    expect(screen.queryByTestId("rich-output-image")).toBeNull();
    expect(screen.getByText("The image output could not be read.")).toBeTruthy();
  });

  it("does not render an unknown mime type", () => {
    render(<RichOutput output={out({ mime: "application/x-evil" as RichOutputEvent["mime"], data: "<script>alert(1)</script>" })} trusted />);
    expect(document.body.innerHTML).not.toContain("<script");
    expect(screen.getByText("This output type is not supported.")).toBeTruthy();
  });
});

describe("table output", () => {
  const rows = Array.from({ length: 5000 }, (_, i) => [String(i), `<img src=x onerror=alert(${i})>`]);

  it("virtualizes the rows and renders cell values as text", () => {
    render(<RichOutput output={out({ mime: "application/json", data: JSON.stringify({ columns: ["n", "html"], rows }) })} trusted />);
    const table = screen.getByTestId("rich-output-table");
    expect(table.getAttribute("aria-rowcount")).toBe("5001");
    const rendered = screen.getAllByRole("row").length;
    expect(rendered).toBeGreaterThan(5);
    expect(rendered).toBeLessThan(100);
    expect(table.querySelector("img")).toBeNull();
    expect(screen.getAllByText("<img src=x onerror=alert(0)>").length).toBeGreaterThan(0);
  });

  it("shows NULL for missing values and rejects a payload of another shape", () => {
    render(<RichOutput output={out({ mime: "application/json", data: JSON.stringify({ columns: ["a"], rows: [[null]] }) })} trusted />);
    expect(screen.getByText("NULL")).toBeTruthy();
    cleanup();
    render(<RichOutput output={out({ mime: "application/json", data: `{"columns": 3}` })} trusted />);
    expect(screen.getByText("The table output could not be read.")).toBeTruthy();
  });

  it("announces truncation with the original size", () => {
    render(
      <RichOutput
        output={out({ mime: "application/json", data: JSON.stringify({ columns: ["a"], rows: [["1"]] }), truncated: true, original_bytes: 2048576 })}
        trusted
      />,
    );
    const banner = screen.getByTestId("rich-output-truncated");
    expect(banner.textContent).toContain("truncated");
    expect(banner.textContent).toContain("2,048,576");
    expect(screen.getByTestId("rich-output-table")).toBeTruthy();
  });

  it("has no truncation banner when nothing was cut", () => {
    render(<RichOutput output={out({ mime: "application/json", data: JSON.stringify({ columns: ["a"], rows: [] }) })} trusted />);
    expect(screen.queryByTestId("rich-output-truncated")).toBeNull();
  });
});

describe("display_data", () => {
  it("prefers html, then svg, then raster, and reads line arrays", () => {
    expect(richFromDisplayData({ "text/plain": "x", "text/html": ["<b>", "x</b>"] })).toMatchObject({ mime: "text/html", data: "<b>x</b>", encoding: "utf8" });
    expect(richFromDisplayData({ "image/png": "AAA=", "image/svg+xml": "<svg/>" })).toMatchObject({ mime: "image/svg+xml", encoding: "utf8" });
    expect(richFromDisplayData({ "image/png": "AAA=" })).toMatchObject({ mime: "image/png", encoding: "base64" });
    expect(richFromDisplayData({ "text/plain": "x" })).toBeNull();
  });
});
