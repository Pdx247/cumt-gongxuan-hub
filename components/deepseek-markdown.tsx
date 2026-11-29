"use client";

import { isValidElement, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Check, Copy } from "lucide-react";

function CopyCodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="ds-md-copy-btn"
      onClick={() => {
        void navigator.clipboard?.writeText(code).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span>{copied ? "已复制" : "复制"}</span>
    </button>
  );
}

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => <h3 className="ds-md-h ds-md-h1">{children}</h3>,
  h2: ({ children }) => <h4 className="ds-md-h ds-md-h2">{children}</h4>,
  h3: ({ children }) => <h5 className="ds-md-h ds-md-h3">{children}</h5>,
  h4: ({ children }) => <h6 className="ds-md-h ds-md-h4">{children}</h6>,
  h5: ({ children }) => <h6 className="ds-md-h ds-md-h4">{children}</h6>,
  h6: ({ children }) => <h6 className="ds-md-h ds-md-h4">{children}</h6>,
  p: ({ children }) => <p className="ds-md-p">{children}</p>,
  ul: ({ children }) => <ul className="ds-md-list">{children}</ul>,
  ol: ({ children }) => <ol className="ds-md-list ds-md-olist">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="ds-md-quote">{children}</blockquote>,
  hr: () => <hr className="ds-md-hr" />,
  table: ({ children }) => (
    <div className="ds-md-table-wrap">
      <table className="ds-md-table">{children}</table>
    </div>
  ),
  a: ({ href, children }) => {
    const safeHref = typeof href === "string" && /^(https?:\/\/|\/|#)/i.test(href) ? href : undefined;
    if (!safeHref) return <span>{children}</span>;
    const external = /^https?:\/\//i.test(safeHref);
    return (
      <a href={safeHref} target={external ? "_blank" : undefined} rel={external ? "noreferrer noopener" : undefined}>
        {children}
      </a>
    );
  },
  pre: ({ children }) => {
    let lang = "code";
    let codeText = "";
    if (isValidElement<{ className?: string; children?: ReactNode }>(children)) {
      const cls = children.props.className || "";
      const m = cls.match(/language-([\w-]+)/);
      if (m) lang = m[1];
      codeText = extractText(children.props.children).replace(/\n$/, "");
    } else {
      codeText = extractText(children).replace(/\n$/, "");
    }
    return (
      <div className="ds-md-code-block">
        <div className="ds-md-code-head">
          <span>{lang}</span>
          <CopyCodeButton code={codeText} />
        </div>
        <pre><code>{codeText}</code></pre>
      </div>
    );
  },
  code: ({ className, children, ...rest }) => {
    const isBlock = Boolean(className && /language-/.test(className));
    if (isBlock) {
      return <code className={className} {...rest}>{children}</code>;
    }
    return <code className="ds-md-inline-code" {...rest}>{children}</code>;
  },
};

function normalizeDeepSeekMath(raw: string): string {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  let inFence = false;
  let fenceChar = "";
  const out: string[] = [];
  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      if (!inFence) { inFence = true; fenceChar = ch; }
      else if (ch === fenceChar) { inFence = false; fenceChar = ""; }
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (/^\s*\\\[\s*$/.test(line) || /^\s*\\\]\s*$/.test(line)) {
      out.push("$$");
      continue;
    }
    const parts = line.split(/(`+[^`]*`+)/g);
    for (let i = 0; i < parts.length; i += 2) {
      parts[i] = parts[i]
        .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
        .replace(/\\\((.+?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);
    }
    out.push(parts.join(""));
  }
  return out.join("\n");
}

export default function DeepSeekMarkdown({
  content,
  compact = false,
}: {
  content: string;
  compact?: boolean;
}) {
  const prepared = useMemo(() => normalizeDeepSeekMath(content || ""), [content]);
  return (
    <div className={compact ? "ds-md ds-md--compact" : "ds-md"}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={MARKDOWN_COMPONENTS}
      >
        {prepared}
      </ReactMarkdown>
    </div>
  );
}
