import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy, Download } from 'lucide-react';
import { extractCodeBlocks } from './codefiles.js';

// Texto puro de um nó HAST (o realce de sintaxe transforma o código em vários <span>).
function textOf(node) {
  if (!node) return '';
  if (node.type === 'text') return node.value || '';
  return (node.children || []).map(textOf).join('');
}

export function downloadText(filename, text) {
  const blob = new Blob([text.endsWith('\n') ? text : `${text}\n`], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.split('/').pop();
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CodeBlock({ className = '', node, block, children, ...props }) {
  const [copied, setCopied] = React.useState(false);
  const language = /language-([\w+#-]+)/.exec(className)?.[1] || block?.lang || 'código';
  const code = (node ? textOf(node) : String(children)).replace(/\n$/, '');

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
        <span className="code-label">{language}{block && !block.guessed && <em title={block.filename}> · {block.filename}</em>}</span>
        <span className="code-buttons">
          {block && (
            <button type="button" onClick={() => downloadText(block.filename, code)} className="code-copy" title={`Baixar ${block.filename}`}>
              <Download size={14} /> Baixar
            </button>
          )}
          <button type="button" onClick={copyCode} className="code-copy" aria-label="Copiar código">
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
        </span>
      </div>
      <pre><code className={className} {...props}>{children}</code></pre>
    </div>
  );
}

export default function MarkdownMessage({ content }) {
  const blocks = React.useMemo(() => extractCodeBlocks(content || ''), [content]);
  const findBlock = node => {
    const offset = node?.position?.start?.offset;
    if (offset === undefined) return null;
    return blocks.find(b => offset >= b.start && offset <= b.end) || null;
  };

  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          code({ className, children, node, ...props }) {
            const isBlock = Boolean(className) || String(textOf(node) || children).includes('\n');
            return isBlock
              ? <CodeBlock className={className} node={node} block={findBlock(node)} {...props}>{children}</CodeBlock>
              : <code className="inline-code" {...props}>{children}</code>;
          },
          a({ href, children, node, ...props }) {
            return <a href={href} target="_blank" rel="noreferrer" {...props}>{children}</a>;
          },
          table({ children, node, ...props }) {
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
