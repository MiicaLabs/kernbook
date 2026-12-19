// @vitest-environment jsdom
import type { Editor } from "@tiptap/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownCell } from "../MarkdownCell";
import type { CodeCellLanguage } from "../slash-items";

// jsdom has no layout; ProseMirror measures ranges when it scrolls the caret into view.
const noRect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => noRect as DOMRect;

afterEach(cleanup);

const SOURCE = "# Title\n\nSome **bold** text.";

function Harness({ initial = SOURCE, onInsertCodeCell, startEditing = false, onSource }: {
  initial?: string;
  onInsertCodeCell?: (l: CodeCellLanguage) => void;
  startEditing?: boolean;
  onSource?: (s: string) => void;
}) {
  const [source, setSource] = useState(initial);
  return (
    <MarkdownCell
      source={source}
      startEditing={startEditing}
      onInsertCodeCell={onInsertCodeCell}
      onChange={(s) => {
        setSource(s);
        onSource?.(s);
      }}
      onDelete={() => {}}
    />
  );
}

const proseMirror = (container: HTMLElement) => container.querySelector<HTMLElement>(".ProseMirror");
const editorOf = (container: HTMLElement) =>
  (proseMirror(container) as (HTMLElement & { editor: Editor }) | null)!.editor;
const mounted = async (container: HTMLElement) => {
  await waitFor(() => expect(proseMirror(container)).not.toBeNull(), { timeout: 8000 });
  return editorOf(container);
};

describe("lazy mount", () => {
  it("renders a static preview without ProseMirror, then mounts the editor on click with the same content", async () => {
    const { container } = render(<Harness />);
    expect(proseMirror(container)).toBeNull();
    expect(screen.getByRole("heading", { name: "Title" })).toBeTruthy();

    fireEvent.doubleClick(screen.getByText("Some", { exact: false }));
    const editor = await mounted(container);

    expect(screen.getByRole("textbox", { name: "Markdown note" })).toBeTruthy();
    expect(editor.getText()).toContain("Some bold text.");
    expect(proseMirror(container)?.querySelector("h1")?.textContent).toBe("Title");
  });

  it("does not rewrite the source just by opening the editor", async () => {
    const onSource = vi.fn();
    const { container } = render(<Harness initial={"- a\n- b\n\n\n\nodd   spacing"} startEditing onSource={onSource} />);
    await mounted(container);
    expect(onSource).not.toHaveBeenCalled();
  });
});

describe("slash menu", () => {
  const typeSlash = async (container: HTMLElement, text: string) => {
    const editor = await mounted(container);
    act(() => {
      editor.commands.focus("end");
      editor.commands.insertContent(text);
    });
    return editor;
  };
  const press = (container: HTMLElement, key: string) => fireEvent.keyDown(proseMirror(container)!, { key });

  it("opens on / and narrows as the query grows", async () => {
    const { container } = render(<Harness initial="" startEditing onInsertCodeCell={() => {}} />);
    await typeSlash(container, "/");
    const menu = await screen.findByTestId("markdown-slash-menu");
    expect(menu.querySelectorAll("[data-testid^='slash-item-']").length).toBeGreaterThan(10);

    act(() => editorOf(container).commands.insertContent("py"));
    await waitFor(() =>
      expect(Array.from(menu.querySelectorAll("[data-testid^='slash-item-']")).map((n) => n.getAttribute("data-testid"))).toEqual([
        "slash-item-python-cell",
      ]),
    );
  });

  it("points the focused editor at the highlighted option and clears it when the menu closes", async () => {
    const { container } = render(<Harness initial="" startEditing />);
    await typeSlash(container, "/heading");
    const menu = await screen.findByTestId("markdown-slash-menu");
    const dom = proseMirror(container)!;
    expect(dom.getAttribute("aria-controls")).toBe(menu.id);
    press(container, "ArrowDown");
    await waitFor(() => expect(dom.getAttribute("aria-activedescendant")).toBe(screen.getByTestId("slash-item-heading-2").id));
    press(container, "Escape");
    await waitFor(() => expect(screen.queryByTestId("markdown-slash-menu")).toBeNull());
    expect(dom.hasAttribute("aria-activedescendant")).toBe(false);
    expect(dom.hasAttribute("aria-controls")).toBe(false);
  });

  it("turns the block into a heading on Enter", async () => {
    const { container } = render(<Harness initial="" startEditing />);
    const editor = await typeSlash(container, "/heading");
    await screen.findByTestId("slash-item-heading-1");
    press(container, "ArrowDown");
    press(container, "Enter");
    await waitFor(() => expect(editor.isActive("heading", { level: 2 })).toBe(true));
    expect(screen.queryByTestId("markdown-slash-menu")).toBeNull();
  });

  it("turns the block into a task list when picked with the mouse", async () => {
    const { container } = render(<Harness initial="" startEditing />);
    const editor = await typeSlash(container, "/to");
    fireEvent.click(await screen.findByTestId("slash-item-todo-list"));
    await waitFor(() => expect(editor.isActive("taskList")).toBe(true));
    expect(editor.getMarkdown()).toContain("- [ ]");
  });

  it("calls onInsertCodeCell for the Rust cell and removes the typed query", async () => {
    const onInsertCodeCell = vi.fn();
    const { container } = render(<Harness initial="" startEditing onInsertCodeCell={onInsertCodeCell} />);
    const editor = await typeSlash(container, "/rust");
    await screen.findByTestId("slash-item-rust-cell");
    press(container, "Enter");
    expect(onInsertCodeCell).toHaveBeenCalledWith("rust");
    expect(editor.getText()).toBe("");
  });

  it.each([
    ["ts", "TypeScript cell", "/typescript"],
    ["js", "JavaScript cell", "/javascript"],
    ["go", "Go cell", "/go"],
  ])("calls onInsertCodeCell with %s", async (language, title, query) => {
    const onInsertCodeCell = vi.fn();
    const { container } = render(<Harness initial="" startEditing onInsertCodeCell={onInsertCodeCell} />);
    await typeSlash(container, query);
    const item = await screen.findByTestId(`slash-item-${language}-cell`);
    expect(item.textContent).toContain(title);
    press(container, "Enter");
    expect(onInsertCodeCell).toHaveBeenCalledWith(language);
  });

  it("hides the code cell entries when the host cannot insert cells", async () => {
    const { container } = render(<Harness initial="" startEditing />);
    await typeSlash(container, "/rust");
    await screen.findByTestId("markdown-slash-menu");
    expect(screen.queryByTestId("slash-item-rust-cell")).toBeNull();
  });

  it("closes on Escape without leaving the note", async () => {
    const { container } = render(<Harness initial="" startEditing />);
    await typeSlash(container, "/");
    await screen.findByTestId("markdown-slash-menu");
    press(container, "Escape");
    await waitFor(() => expect(screen.queryByTestId("markdown-slash-menu")).toBeNull());
    expect(proseMirror(container)).not.toBeNull();
  });
});

describe("bubble menu", () => {
  it("formats the selection and only accepts http(s) links", async () => {
    const onSource = vi.fn();
    const { container } = render(<Harness initial="hello world" startEditing onSource={onSource} />);
    const editor = await mounted(container);
    act(() => {
      editor.commands.focus();
      editor.commands.selectAll();
    });

    const menu = await screen.findByTestId("markdown-bubble-menu");
    expect(menu.getAttribute("role")).toBe("toolbar");

    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    await waitFor(() => expect(editor.getMarkdown().trim()).toBe("**hello world**"));

    fireEvent.change(screen.getByLabelText("Turn into"), { target: { value: "h2" } });
    await waitFor(() => expect(editor.getMarkdown()).toContain("## **hello world**"));

    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    const input = await screen.findByLabelText("Link address");
    const apply = screen.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
    expect(apply.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "https://example.com" } });
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    await waitFor(() => expect(editor.getMarkdown()).toContain("](https://example.com)"));
  });
});

describe("raw toggle", () => {
  it("switches to the exact source and back with no loss", async () => {
    const source = "# T\n\n- [x] done\n\n> [!NOTE]\n> n\n\n| a | b |\n| - | - |\n| 1 | 2 |\n";
    const onSource = vi.fn();
    const { container } = render(<Harness initial={source} onSource={onSource} />);
    const toggle = screen.getByTestId("markdown-mode-toggle");

    fireEvent.click(toggle);
    const area = screen.getByRole("textbox", { name: "Markdown source" }) as HTMLTextAreaElement;
    expect(area.value).toBe(source);
    expect(proseMirror(container)).toBeNull();

    fireEvent.change(area, { target: { value: `${source}\nmore` } });
    fireEvent.click(toggle);
    const editor = await mounted(container);
    expect(editor.getMarkdown()).toContain("- [x] done");
    expect(editor.getText()).toContain("more");

    fireEvent.click(toggle);
    expect((screen.getByRole("textbox", { name: "Markdown source" }) as HTMLTextAreaElement).value).toBe(`${source}\nmore`);
    expect(onSource).toHaveBeenCalledTimes(1);
  });
});

describe("paste", () => {
  it("neutralizes script, event handler and javascript: payloads", async () => {
    const { container } = render(<Harness initial="" startEditing />);
    const editor = await mounted(container);
    act(() => {
      editor.commands.focus();
      fireEvent.paste(proseMirror(container)!, {
        clipboardData: {
          getData: (t: string) =>
            t === "text/html"
              ? '<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><p onclick="evil()">safe</p>'
              : t === "text/plain" ? "x safe" : "",
        },
      });
    });
    const html = container.innerHTML;
    expect(html).not.toMatch(/<script|onerror|onclick|javascript:/i);
    expect(container.querySelector("img")).toBeNull();
    expect(editor.getMarkdown()).not.toMatch(/javascript:|script|onerror/i);
    expect(editor.getText()).toContain("safe");
  });

  it("parses pasted plain-text Markdown into blocks", async () => {
    const { container } = render(<Harness initial="" startEditing />);
    const editor = await mounted(container);
    act(() => {
      editor.commands.focus();
      fireEvent.paste(proseMirror(container)!, {
        clipboardData: { getData: (t: string) => (t === "text/plain" ? "## Pasted\n\n- one\n- two" : "") },
      });
    });
    await waitFor(() => expect(editor.isActive("bulletList")).toBe(true));
    expect(proseMirror(container)?.querySelector("h2")?.textContent).toBe("Pasted");
  });
});

describe("raw HTML in a loaded note", () => {
  const HOSTILE = "# Note\n\n<img src=x onerror=alert(1)>\n\n<script>alert(2)</script>\n\nafter";
  const live = (root: ParentNode) =>
    Array.from(root.querySelectorAll("*")).filter(
      (el) => el.tagName === "SCRIPT" || el.tagName === "IMG" || Array.from(el.attributes).some((a) => a.name.startsWith("on")),
    );

  it("never builds a script, an image or an event handler, in the preview, the editor or Raw mode", async () => {
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const { container } = render(<Harness initial={HOSTILE} />);
    expect(live(container)).toEqual([]);

    fireEvent.doubleClick(screen.getByText("after"));
    await mounted(container);
    expect(live(container)).toEqual([]);

    fireEvent.click(screen.getByTestId("markdown-mode-toggle"));
    const area = screen.getByRole("textbox", { name: "Markdown source" }) as HTMLTextAreaElement;
    expect(area.value).toBe(HOSTILE);
    expect(live(container)).toEqual([]);
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
  });
});

describe("split mode", () => {
  it("shows the source next to its preview and formats the selection", async () => {
    const onSource = vi.fn();
    render(<Harness initial="hello world" onSource={onSource} />);
    fireEvent.click(screen.getByTestId("markdown-mode-split"));
    const split = screen.getByTestId("markdown-split");
    const area = screen.getByRole("textbox", { name: "Markdown source" }) as HTMLTextAreaElement;
    expect(split.textContent).toContain("hello world");
    area.setSelectionRange(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    await waitFor(() => expect(area.value).toBe("**hello** world"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("markdown-split")).toBeNull();
  });
});
