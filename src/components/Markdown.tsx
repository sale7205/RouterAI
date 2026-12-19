"use client";

import { isValidElement, memo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import CodeBlock from "./CodeBlock";

/** Flattens a rendered node tree back to the source text, for copying. */
function nodeToText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join("");
  if (isValidElement(node)) {
    return nodeToText((node.props as { children?: ReactNode }).children);
  }
  return "";
}

function MarkdownImpl({ content }: { content: string }) {
  return (
    <div className="prose-chat">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        // `detect: false` keeps unlabelled blocks plain instead of guessing wrong.
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          pre({ children }) {
            const child = Array.isArray(children) ? children[0] : children;
            if (isValidElement(child)) {
              const props = child.props as {
                className?: string;
                children?: ReactNode;
              };
              const language = /language-([\w+-]+)/.exec(props.className ?? "")?.[1];
              return (
                <CodeBlock
                  language={language}
                  rawText={nodeToText(props.children).replace(/\n$/, "")}
                >
                  <code className={props.className}>{props.children}</code>
                </CodeBlock>
              );
            }
            return <pre>{children}</pre>;
          },
          a({ children, href }) {
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

// Streaming re-renders on every token, so skip the parse when text is unchanged.
const Markdown = memo(MarkdownImpl, (prev, next) => prev.content === next.content);
Markdown.displayName = "Markdown";

export default Markdown;
