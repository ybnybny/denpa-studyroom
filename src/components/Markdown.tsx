import { Children, isValidElement, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { Check, Copy, ExternalLink } from 'lucide-react'
import 'katex/dist/katex.min.css'
import { languageLabel, normalizeMarkdown } from '../lib/markdown'
import { copyToClipboard } from '../lib/media'

function textFromNode(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textFromNode).join('')
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode }
    return textFromNode(props.children)
  }
  return ''
}

function CopyButton({ text, label = '复制' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="code-copy"
      onClick={async (e) => {
        e.stopPropagation()
        const ok = await copyToClipboard(text)
        if (ok) {
          setDone(true)
          window.setTimeout(() => setDone(false), 1600)
        }
      }}
      aria-label={label}
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
      <span>{done ? '已复制' : label}</span>
    </button>
  )
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const first = Children.toArray(children)[0]
  let lang = ''
  if (isValidElement(first)) {
    const props = first.props as { className?: string; children?: ReactNode }
    const match = /language-([\w+#-]+)/.exec(props.className || '')
    if (match) lang = match[1]
  }
  const raw = textFromNode(children).replace(/\n$/, '')
  return (
    <div className="code-block">
      <div className="code-head">
        <span className="code-lang mono">{languageLabel(lang) || '代码'}</span>
        <CopyButton text={raw} />
      </div>
      <pre>{children}</pre>
    </div>
  )
}

export function Markdown({ content, className = '', compact = false }: { content: string; className?: string; compact?: boolean }) {
  const normalized = normalizeMarkdown(content || '')
  return (
    <div className={`markdown ${compact ? 'markdown-compact' : ''} ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false, trust: false, output: 'html' }], [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          a: ({ href, children, ...props }) => (
            <a href={href} target="_blank" rel="noreferrer noopener" {...props}>
              {children}
              <ExternalLink size={12} className="inline-ext" aria-hidden="true" />
            </a>
          ),
          table: ({ children }) => (
            <div className="table-scroll">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  )
}

export { CopyButton }
