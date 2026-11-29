"use client";

import { isValidElement, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Check, Copy } from "lucide-react";

function CopyCodeBtn({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="cmt-md-copy"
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

const BLOCK_LINE_RE = /^\s*(?:#{1,6}\s|[-*+]\s|\d+\.\s|>\s?|\||```|~~~|\$\$|(?:[-*_]\s*){3,}$)/;

function normalizeMathOutsideInlineCode(line: string): string {
  // Split by inline code spans (`...`) so code literals like `\(a\)` are never touched
  const parts = line.split(/(`+[^`]*`+)/g);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]
      .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
      .replace(/\\\((.+?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);
  }
  return parts.join("");
}

function prepareCommentMarkdown(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, "\n");
  // Convert multi-line \[ ... \] blocks outside fenced code blocks first
  const rawLines = normalized.split("\n");
  let inFence = false;
  let fenceChar = "";
  const preLines: string[] = [];
  for (const line of rawLines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      if (!inFence) { inFence = true; fenceChar = ch; }
      else if (ch === fenceChar) { inFence = false; fenceChar = ""; }
      preLines.push(line);
      continue;
    }
    if (inFence) {
      preLines.push(line);
      continue;
    }
    if (/^\s*\\\[\s*$/.test(line)) { preLines.push("$$"); continue; }
    if (/^\s*\\\]\s*$/.test(line)) { preLines.push("$$"); continue; }
    preLines.push(normalizeMathOutsideInlineCode(line));
  }

  const lines = preLines.join("\n").split("\n");
  inFence = false;
  fenceChar = "";
  let inMathBlock = false;
  const out: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (/^\s*\$\$\s*$/.test(line)) {
      inMathBlock = !inMathBlock;
      out.push(line);
      continue;
    }
    if (inMathBlock) {
      out.push(line);
      continue;
    }
    const next = i + 1 < lines.length ? lines[i + 1] : "";
    const shouldBreak = Boolean(
      line.trim()
      && next.trim()
      && !BLOCK_LINE_RE.test(line)
      && !BLOCK_LINE_RE.test(next)
      && !line.endsWith("  "),
    );
    out.push(shouldBreak ? `${line}  ` : line);
  }
  return out.join("\n");
}

const COMPONENTS: Components = {
  h1: ({ children }) => <h3 className="cmt-md-h cmt-md-h1">{children}</h3>,
  h2: ({ children }) => <h4 className="cmt-md-h cmt-md-h2">{children}</h4>,
  h3: ({ children }) => <h5 className="cmt-md-h cmt-md-h3">{children}</h5>,
  h4: ({ children }) => <h6 className="cmt-md-h cmt-md-h4">{children}</h6>,
  h5: ({ children }) => <h6 className="cmt-md-h cmt-md-h4">{children}</h6>,
  h6: ({ children }) => <h6 className="cmt-md-h cmt-md-h4">{children}</h6>,
  p: ({ children }) => <p className="cmt-md-p">{children}</p>,
  ul: ({ children }) => <ul className="cmt-md-list">{children}</ul>,
  ol: ({ children }) => <ol className="cmt-md-list cmt-md-olist">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="cmt-md-quote">{children}</blockquote>,
  hr: () => <hr className="cmt-md-hr" />,
  table: ({ children }) => (
    <div className="cmt-md-table-wrap">
      <table className="cmt-md-table">{children}</table>
    </div>
  ),
  a: ({ href, children }) => {
    const safeHref = typeof href === "string" && /^(https?:\/\/|\/|#)/i.test(href) ? href : undefined;
    if (!safeHref) return <span>{children}</span>;
    const external = /^https?:\/\//i.test(safeHref);
    return (
      <a
        href={safeHref}
        className="cmt-md-link"
        target={external ? "_blank" : undefined}
        rel={external ? "noreferrer noopener" : undefined}
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }) => {
    const safeSrc = typeof src === "string" && /^https?:\/\//i.test(src) ? src : "";
    const label = alt?.trim() || "查看图片";
    if (!safeSrc) return <span>[{label}]</span>;
    return (
      <a href={safeSrc} className="cmt-md-link" target="_blank" rel="noreferrer noopener">
        [图片：{label}]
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
      <div className="cmt-md-code-block">
        <div className="cmt-md-code-head">
          <span>{lang}</span>
          <CopyCodeBtn code={codeText} />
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
    return <code className="cmt-md-inline-code" {...rest}>{children}</code>;
  },
};

export default function CommentMarkdown({
  content,
  muted = false,
  inverted = false,
  className = "",
}: {
  content: string;
  muted?: boolean;
  inverted?: boolean;
  className?: string;
}) {
  const prepared = useMemo(() => prepareCommentMarkdown(content || ""), [content]);
  return (
    <div className={`cmt-md ${muted ? "is-muted" : ""} ${inverted ? "is-inverted" : ""} ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={COMPONENTS}
      >
        {prepared}
      </ReactMarkdown>
    </div>
  );
}
