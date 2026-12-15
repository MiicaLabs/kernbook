import { createElement } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTransport } from "../../context/transport-context";
import { isHttpUrl } from "./sanitize";

// react-markdown renders to React elements and drops raw HTML, so no markup is injected as a string.
// `node` (the syntax-tree node) is not a DOM attribute and is dropped before spreading.
const styled =
  (tag: keyof React.JSX.IntrinsicElements, className: string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ({ node: _node, ...props }: any) =>
    createElement(tag, { ...props, className });

function ExternalLink({ href, children }: { href?: string; children?: React.ReactNode }) {
  const { openExternalUrl } = useTransport();
  return (
    <a
      href={href && isHttpUrl(href) ? href : undefined}
      className="text-primary underline underline-offset-2"
      target="_blank"
      rel="noreferrer noopener"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (href && isHttpUrl(href)) void openExternalUrl(href);
      }}
    >
      {children}
    </a>
  );
}

const COMPONENTS: Components = {
  h1: styled("h1", "text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface mt-1 mb-2"),
  h2: styled("h2", "text-[19px] leading-7 font-semibold tracking-[-0.2px] text-on-surface mt-3 mb-1.5"),
  h3: styled("h3", "text-[16px] leading-6 font-semibold text-on-surface mt-2 mb-1"),
  p: styled("p", "text-[14px] leading-[22px] text-on-surface-variant my-1.5"),
  ul: styled("ul", "list-disc pl-5 my-1.5 text-[14px] leading-[22px] text-on-surface-variant"),
  ol: styled("ol", "list-decimal pl-5 my-1.5 text-[14px] leading-[22px] text-on-surface-variant"),
  blockquote: styled("blockquote", "border-l-2 border-outline pl-3 my-2 text-on-surface-variant italic"),
  hr: styled("hr", "my-3 border-divider"),
  a: ({ node: _node, href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
  // Fenced blocks arrive as <pre><code class="language-x">; only inline code gets the pill.
  code: ({ node: _node, className, ...props }) => (
    <code
      {...props}
      className={
        className
          ? `font-mono text-[12px] ${className}`
          : "font-mono text-[12px] px-1 py-0.5 rounded-[4px] bg-surface-inset text-on-surface"
      }
    />
  ),
  pre: styled("pre", "font-mono text-[12px] leading-relaxed my-2 p-3 rounded-[10px] bg-surface-inset border border-divider overflow-x-auto"),
  table: ({ node: _node, ...props }) => (
    <div className="my-2 overflow-x-auto">
      <table {...props} className="border-collapse text-[13px] text-on-surface-variant" />
    </div>
  ),
  th: styled("th", "px-3 py-1 text-left font-medium text-on-surface border-b border-divider"),
  td: styled("td", "px-3 py-1 border-b border-divider/60"),
};

/** The lightweight read view; also what an inactive note renders, with no editor mounted. */
export function StaticMarkdown({ source }: { source: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
      {source}
    </ReactMarkdown>
  );
}
