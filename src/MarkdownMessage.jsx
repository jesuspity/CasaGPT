import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';

function CodeBlock({ className = '', children, ...props }) {
  const [copied, setCopied] = React.useState(false);
  const language = /language-([\w-]+)/.exec(className)?.[1] || 'código';
  const code = String(children).replace(/\n$/, '');

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="code-frame">
      <div className="code-toolbar">
        <span>{language}</span>
        <button type="button" onClick={copyCode} className="code-copy" aria-label="Copiar código">
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <pre><code className={className} {...props}>{code}</code></pre>
    </div>
  );
}

export default function MarkdownMessage({ content }) {
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          code({ className, children, ...props }) {
            const isBlock = Boolean(className) || String(children).includes('\n');
            return isBlock
              ? <CodeBlock className={className} {...props}>{children}</CodeBlock>
              : <code className="inline-code" {...props}>{children}</code>;
          },
          a({ href, children, ...props }) {
            return <a href={href} target="_blank" rel="noreferrer" {...props}>{children}</a>;
          },
          table({ children, ...props }) {
            return <div className="table-wrap"><table {...props}>{children}</table></div>;
          },
          pre({ children }) {
            return <>{children}</>;
          }
        }}
      >
        {content || ''}
      </ReactMarkdown>
    </div>
  );
}
