/** Normalize model LaTeX delimiters and strip markdown for previews. */

function replaceMathDelimiters(text: string): string {
  return text
    .replace(/\\\[/g, '$$')
    .replace(/\\\]/g, '$$')
    .replace(/\\\(/g, '$')
    .replace(/\\\)/g, '$')
}

/**
 * Convert \( \) and \[ \] to $...$ / $$...$$ outside code, so KaTeX can read
 * whatever delimiter the model happens to use.
 */
export function normalizeMarkdown(input: string): string {
  if (!input) return ''
  const parts = input.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g)
  return parts.map((part) => {
    if (/^(```|~~~)/.test(part)) return part
    const inlineParts = part.split(/(`+[^`]*`+)/g)
    return inlineParts.map((seg) => (seg.startsWith('`') ? seg : replaceMathDelimiters(seg))).join('')
  }).join('')
}

/** Make plain text from markdown for previews, titles and search. */
export function stripMarkdown(input: string, maxLength = 120): string {
  const text = (input || '')
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' [公式] ')
    .replace(/\$[^$\n]+\$/g, ' [公式] ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= maxLength) return text
  return `${text.slice(0, maxLength)}…`
}

/** Extract readable text from an HTML-free markdown string (used for selection fallback). */
export function plainFromMarkdown(input: string): string {
  return stripMarkdown(input, 1_000_000)
}

/** Basic code language label normalization for display. */
export function languageLabel(lang?: string): string {
  if (!lang) return ''
  const map: Record<string, string> = {
    js: 'JavaScript',
    javascript: 'JavaScript',
    ts: 'TypeScript',
    typescript: 'TypeScript',
    py: 'Python',
    python: 'Python',
    cpp: 'C++',
    'c++': 'C++',
    c: 'C',
    cs: 'C#',
    java: 'Java',
    rs: 'Rust',
    rust: 'Rust',
    go: 'Go',
    sql: 'SQL',
    sh: 'Shell',
    bash: 'Bash',
    html: 'HTML',
    css: 'CSS',
    json: 'JSON',
  }
  return map[lang.toLowerCase()] || lang
}
