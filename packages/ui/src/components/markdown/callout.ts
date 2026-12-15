import { Node, mergeAttributes } from "@tiptap/core";

export const CALLOUT_KINDS = ["NOTE", "TIP", "WARNING"] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: { setCallout: (kind?: CalloutKind) => ReturnType };
  }
}

const OPENER = new RegExp(`^> ?\\[!(${CALLOUT_KINDS.join("|")})\\][ \\t]*(?:\\n|$)((?:>[^\\n]*(?:\\n|$))*)`);

/** A GitHub alert: a blockquote whose first line is `[!NOTE]`, `[!TIP]` or `[!WARNING]`. */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      kind: {
        default: "NOTE" as CalloutKind,
        parseHTML: (el) => el.getAttribute("data-callout") ?? "NOTE",
        renderHTML: (attrs) => ({ "data-callout": attrs.kind }),
      },
    };
  },

  parseHTML: () => [{ tag: "div[data-callout]" }],

  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { role: "note" }), 0],

  addCommands() {
    return {
      setCallout:
        (kind = "NOTE") =>
        ({ commands }) =>
          commands.wrapIn(this.name, { kind }),
    };
  },

  markdownTokenizer: {
    name: "callout",
    level: "block",
    start: (src) => src.indexOf("> [!"),
    tokenize(src, _tokens, lexer) {
      const match = OPENER.exec(src);
      if (!match) return undefined;
      const body = match[2].replace(/^> ?/gm, "");
      return { type: "callout", raw: match[0], kind: match[1], tokens: lexer.blockTokens(body) };
    },
  },

  parseMarkdown: (token, helpers) => ({
    type: "callout",
    attrs: { kind: token.kind ?? "NOTE" },
    content: helpers.parseChildren(token.tokens ?? []),
  }),

  renderMarkdown: (node, helpers) => {
    const body = helpers.renderChildren(node.content ?? [], "\n\n");
    const lines = body.split("\n").map((line) => (line ? `> ${line}` : ">"));
    return [`> [!${node.attrs?.kind ?? "NOTE"}]`, ...lines].join("\n");
  },
});
