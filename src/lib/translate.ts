import { buildUserBlocks, streamAssistant } from './ai'
import { TRANSLATE_EXPLAIN_EXTRA, TRANSLATE_SYSTEM } from './prompts'
import { compressImageFile } from './media'
import type { AppSettings, ImageAttachment } from './types'

export type TranslateLang = 'auto_zh' | 'en_zh' | 'ja_zh' | 'zh_en' | 'zh_ja'
export type TranslateMode = 'natural' | 'bilingual' | 'explain'

export const LANG_OPTIONS: { value: TranslateLang; label: string; source: string; target: string; short: string }[] = [
  { value: 'auto_zh', label: '自动 → 中文', source: '', target: '简体中文', short: '→ 中文' },
  { value: 'en_zh', label: '英文 → 中文', source: '英文', target: '简体中文', short: '英 → 中' },
  { value: 'ja_zh', label: '日文 → 中文', source: '日文', target: '简体中文', short: '日 → 中' },
  { value: 'zh_en', label: '中文 → 英文', source: '中文', target: '英文', short: '中 → 英' },
  { value: 'zh_ja', label: '中文 → 日文', source: '中文', target: '日文', short: '中 → 日' },
]

export const MODE_OPTIONS: { value: TranslateMode; label: string; hint: string }[] = [
  { value: 'natural', label: '自然译文', hint: '只给译文，读着顺。' },
  { value: 'bilingual', label: '双语对照', hint: '原文一段，译文一段。' },
  { value: 'explain', label: '通俗讲解', hint: '译文 + 难句解释，适合啃教材。' },
]

export interface TranslateSegment {
  source: string
  translation: string
}

export function langInfo(lang: TranslateLang) {
  return LANG_OPTIONS.find((l) => l.value === lang) || LANG_OPTIONS[0]
}

export function splitIntoChunks(text: string, limit = 3200): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim()
  if (!clean) return []
  if (clean.length <= limit) return [clean]
  const paragraphs = clean.split(/\n{2,}/)
  const chunks: string[] = []
  let current = ''
  const pushCurrent = () => {
    if (current.trim()) chunks.push(current.trim())
    current = ''
  }
  for (const para of paragraphs) {
    const piece = para.trim()
    if (!piece) continue
    if (piece.length > limit) {
      // keep fenced code blocks whole where possible
      if (/^```/.test(piece)) {
        pushCurrent()
        chunks.push(piece)
        continue
      }
      const sentences = piece.split(/(?<=[。！？.!?；;])\s*/)
      for (const sentence of sentences) {
        if ((current + '\n\n' + sentence).length > limit && current.trim()) pushCurrent()
        if (sentence.length > limit) {
          // hard split at newlines, then characters
          const lines = sentence.split('\n')
          let lineBuf = ''
          for (const line of lines) {
            if ((lineBuf + '\n' + line).length > limit && lineBuf.trim()) {
              if ((current + '\n\n' + lineBuf).length > limit) pushCurrent()
              current += (current ? '\n\n' : '') + lineBuf
              lineBuf = ''
            }
            lineBuf += (lineBuf ? '\n' : '') + line
          }
          if (lineBuf) {
            if ((current + '\n\n' + lineBuf).length > limit && current.trim()) pushCurrent()
            current += (current ? '\n\n' : '') + lineBuf
          }
        } else {
          current += (current ? '\n\n' : '') + sentence
        }
      }
      continue
    }
    if ((current + '\n\n' + piece).length > limit && current.trim()) pushCurrent()
    current += (current ? '\n\n' : '') + piece
  }
  pushCurrent()
  return chunks
}

function buildPrompt(lang: TranslateLang, mode: TranslateMode, chunkIndex: number, total: number, fileName?: string): string {
  const info = langInfo(lang)
  const direction = info.source ? `把下面的${info.source}翻译成${info.target}` : `把下面的内容翻译成${info.target}（先判断原文语言）`
  const parts = [`${direction}。`]
  if (total > 1) parts.push(`这是第 ${chunkIndex + 1}/${total} 段。只翻译这一段，不要总结，不要接上一段的内容。`)
  if (fileName) parts.push(`来源文件：${fileName}。`)
  if (mode === 'explain') parts.push('除了译文，还要用简单中文解释难句和术语；解释放在译文后面或必要处，不要写成教科书。')
  parts.push('只输出译文（和讲解），不要写“以下是翻译”。保留公式、代码、链接和段落结构。金额不要留下孤立的 $ 符号。')
  return parts.join('\n')
}

async function callChunk(
  text: string,
  lang: TranslateLang,
  mode: TranslateMode,
  index: number,
  total: number,
  settings: AppSettings,
  signal?: AbortSignal,
  onText?: (partial: string) => void,
  fileName?: string,
): Promise<string> {
  const info = langInfo(lang)
  const system = mode === 'explain' ? `${TRANSLATE_SYSTEM}\n\n${TRANSLATE_EXPLAIN_EXTRA}` : TRANSLATE_SYSTEM
  const userText = `${buildPrompt(lang, mode, index, total, fileName)}\n\n---\n${text}\n---`
  const result = await streamAssistant({
    settings,
    system,
    messages: [{ role: 'user', content: buildUserBlocks(userText) }],
    thinking: 'off',
    maxTokens: 6000,
    signal,
    onText,
  })
  const out = result.text.trim()
  if (!out) throw new Error('这一段没翻出来，再试一次。')
  return out
}

export async function translateText(input: {
  text: string
  lang: TranslateLang
  mode: TranslateMode
  settings: AppSettings
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
  onPartial?: (index: number, partial: string, total: number) => void
  fileName?: string
}): Promise<TranslateSegment[]> {
  const chunks = splitIntoChunks(input.text)
  if (chunks.length === 0) throw new Error('先放点要翻译的文字进来。')
  if (input.text.length > 70_000) throw new Error('这篇太长了（超过 7 万字）。先翻其中一部分，或者分成几份再翻。')
  const segments: TranslateSegment[] = []
  for (let i = 0; i < chunks.length; i++) {
    input.onProgress?.(i, chunks.length)
    const translation = await callChunk(
      chunks[i],
      input.lang,
      input.mode,
      i,
      chunks.length,
      input.settings,
      input.signal,
      (partial) => input.onPartial?.(i, partial, chunks.length),
      input.fileName,
    )
    segments.push({ source: chunks[i], translation })
    input.onProgress?.(i + 1, chunks.length)
  }
  return segments
}

export async function translateImage(input: {
  image: ImageAttachment
  lang: TranslateLang
  mode: TranslateMode
  settings: AppSettings
  signal?: AbortSignal
  onText?: (partial: string) => void
  fileName?: string
}): Promise<TranslateSegment> {
  const info = langInfo(input.lang)
  const system = input.mode === 'explain' ? `${TRANSLATE_SYSTEM}\n\n${TRANSLATE_EXPLAIN_EXTRA}` : TRANSLATE_SYSTEM
  const direction = info.source ? `把图片里的${info.source}文字翻译成${info.target}` : `把图片里的文字翻译成${info.target}（先判断原文语言）`
  const prompt = [
    `${direction}。`,
    input.fileName ? `来源图片：${input.fileName}。` : '',
    '先看清图片。只输出译文（和讲解），不要复述原文，不要写“以下是翻译”。看不清的地方写“这里看不清”，不要猜。',
    '数学公式用 LaTeX：行内 $...$，独立 $$...$$。金额不要留下孤立的 $ 符号。',
  ].filter(Boolean).join('\n')
  const content = [
    ...buildUserBlocks('', [{ dataUrl: input.image.dataUrl }]),
    { type: 'text' as const, text: prompt },
  ]
  const result = await streamAssistant({
    settings: input.settings,
    system,
    messages: [{ role: 'user', content }],
    thinking: 'low',
    maxTokens: 6000,
    signal: input.signal,
    onText: input.onText,
  })
  const out = result.text.trim()
  if (!out) throw new Error('图片里的文字没翻出来，换一张清楚点的试试。')
  return { source: '（图片原文）', translation: out }
}

export interface ExtractedDoc {
  kind: 'text' | 'image'
  text: string
  image?: ImageAttachment
  fileName: string
  pageCount?: number
}

function cleanPdfText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function extractPdfText(file: File, onProgress?: (page: number, total: number) => void): Promise<{ text: string; pages: number }> {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const buffer = await file.arrayBuffer()
  const doc = await pdfjs.getDocument({ data: buffer }).promise
  const parts: string[] = []
  const total = doc.numPages
  for (let p = 1; p <= total; p++) {
    onProgress?.(p, total)
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    let pageText = ''
    let lastY: number | null = null
    for (const item of content.items) {
      if (!('str' in item)) continue
      const text = (item as { str: string; transform?: number[] }).str
      const y = (item as { transform?: number[] }).transform?.[5] ?? 0
      if (lastY !== null && Math.abs(y - lastY) > 4) pageText += '\n'
      pageText += text
      lastY = y
    }
    parts.push(pageText.trim())
  }
  await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.()
  return { text: cleanPdfText(parts.join('\n\n')), pages: total }
}

export async function extractDocument(file: File, onProgress?: (message: string) => void): Promise<ExtractedDoc> {
  const name = file.name || 'document'
  const lower = name.toLowerCase()
  if (file.size > 30 * 1024 * 1024) throw new Error('文件太大了（超过 30MB）。分页或压缩一下再发。')
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lower)) {
    onProgress?.('正在处理图片……')
    const image = await compressImageFile(file)
    return { kind: 'image', text: '', image, fileName: name }
  }
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    onProgress?.('正在读 PDF……')
    const { text, pages } = await extractPdfText(file, (page, total) => onProgress?.(`正在读 PDF：第 ${page} / ${total} 页`
    ))
    if (text.replace(/\s/g, '').length < 20) {
      throw new Error('这份 PDF 里取不到文字，可能是扫描件。截图或拍照后按“图片”翻译，或者复制文字再翻。')
    }
    return { kind: 'text', text, fileName: name, pageCount: pages }
  }
  if (lower.endsWith('.docx')) {
    onProgress?.('正在读 Word 文档……')
    const mammoth = await import('mammoth')
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    const text = cleanPdfText(result.value || '')
    if (text.length < 10) throw new Error('这个 Word 文档里好像没有文字。')
    return { kind: 'text', text, fileName: name }
  }
  if (lower.endsWith('.doc')) {
    throw new Error('旧版 .doc 读不了。用 Word 另存为 .docx 或 PDF 再发。')
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown') || file.type.startsWith('text/')) {
    onProgress?.('正在读文本……')
    const text = cleanPdfText(await file.text())
    if (!text) throw new Error('这个文件是空的。')
    return { kind: 'text', text, fileName: name }
  }
  throw new Error('支持 PDF、DOCX、TXT、MD 和图片。其他格式先转成这些再发。')
}

export function buildTranslationNote(input: {
  segments: TranslateSegment[]
  mode: TranslateMode
  lang: TranslateLang
  fileName?: string
}): { title: string; content: string } {
  const info = langInfo(input.lang)
  const first = input.segments[0]?.source || ''
  const baseTitle = input.fileName ? input.fileName.replace(/\.[a-z0-9]+$/i, '') : first.replace(/\s+/g, ' ').slice(0, 26) || '翻译'
  const title = `翻译：${baseTitle}`.slice(0, 70)
  const lines: string[] = []
  lines.push(`> 来源：${input.fileName || '粘贴的文字'} · ${info.source || '自动识别'} → ${info.target}`)
  lines.push('')
  if (input.mode === 'bilingual') {
    for (const seg of input.segments) {
      if (seg.source.trim()) {
        lines.push('【原文】')
        lines.push('')
        lines.push(seg.source)
        lines.push('')
      }
      lines.push('【译文】')
      lines.push('')
      lines.push(seg.translation)
      lines.push('')
    }
  } else {
    for (const seg of input.segments) {
      lines.push(seg.translation)
      lines.push('')
    }
  }
  return { title, content: lines.join('\n').trim() }
}
