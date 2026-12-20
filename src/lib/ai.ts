import type { AppSettings, UsageInfo } from './types'

export const DEFAULT_BASE_URL = 'https://api.deepseek.com/anthropic'
export const MODELS = [
  { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', note: '快，支持看图，日常首选' },
  { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', note: '更稳，适合难题，也更好' },
] as const

export class AiError extends Error {
  status?: number
  code: string
  retryable: boolean
  constructor(message: string, opts: { status?: number; code?: string; retryable?: boolean; cause?: unknown } = {}) {
    super(message, { cause: opts.cause })
    this.name = 'AiError'
    this.status = opts.status
    this.code = opts.code ?? 'AI_ERROR'
    this.retryable = opts.retryable ?? false
  }
}

export function messagesUrl(baseUrl: string): string {
  const root = (baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
  if (/\/v1$/i.test(root)) return `${root}/messages`
  return `${root}/v1/messages`
}

function apiHeaders(apiKey: string): Record<string, string> {
  return {
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
  }
}

export type ApiBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }

export interface ApiMessage {
  role: 'user' | 'assistant'
  content: ApiBlock[]
}

export interface AiImageInput {
  dataUrl: string
}

export interface ToolSpec {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

export interface ThinkingOption {
  mode: 'off' | 'low' | 'high'
}

export interface StreamRequest {
  settings: Pick<AppSettings, 'apiKey' | 'baseUrl' | 'model' | 'thinking'>
  system?: string
  messages: ApiMessage[]
  tools?: ToolSpec[]
  toolChoice?: { type: 'auto' } | { type: 'tool'; name: string } | { type: 'none' }
  thinking?: ThinkingOption['mode']
  maxTokens?: number
  temperature?: number
  signal?: AbortSignal
  onText?: (delta: string) => void
  onThinking?: (delta: string) => void
}

export interface AiToolCall {
  id: string
  name: string
  input: unknown
  rawInput: string
}

export interface StreamResult {
  text: string
  thinking: string
  toolCalls: AiToolCall[]
  assistantContent: ApiBlock[]
  usage: UsageInfo
  stopReason: string
  assistantMessage: ApiMessage
}

interface WireBlock {
  type: string
  text?: string
  thinking?: string
  signature?: string
  id?: string
  name?: string
  input?: unknown
  partial_json?: string
}

function thinkingBody(mode: 'off' | 'low' | 'high') {
  if (mode === 'off') return { thinking: { type: 'disabled' as const } }
  return {
    thinking: { type: 'enabled' as const },
    output_config: { effort: mode === 'high' ? 'high' as const : 'low' as const },
  }
}

function friendlyStatus(status: number, detail: string): AiError {
  const extra = detail ? `（${detail.slice(0, 160)}）` : ''
  if (status === 401 || status === 403) {
    return new AiError('API Key 不对或已失效。到「我的 → 设置」里换一个。', { status, code: 'AUTH', retryable: false })
  }
  if (status === 402) {
    return new AiError('DeepSeek 余额不足了。去 platform.deepseek.com 充一点，再回来。', { status, code: 'QUOTA', retryable: false })
  }
  if (status === 429) {
    return new AiError('请求太快了，等几秒再试。', { status, code: 'RATE_LIMIT', retryable: true })
  }
  if (status === 400 || status === 413) {
    return new AiError(`这次请求没被接受${extra}。`, { status, code: 'BAD_REQUEST', retryable: false })
  }
  if (status >= 500) {
    return new AiError('DeepSeek 那边有点卡，稍后再试。', { status, code: 'SERVER', retryable: true })
  }
  return new AiError(`请求失败${extra}。`, { status, code: `HTTP_${status}`, retryable: status >= 500 })
}

async function errorFromResponse(response: Response): Promise<AiError> {
  let detail = ''
  try {
    const text = await response.text()
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string; type?: string } }
      detail = parsed.error?.message || parsed.error?.type || ''
    } catch {
      detail = text.slice(0, 300)
    }
  } catch {
    // ignore body read failure
  }
  return friendlyStatus(response.status, detail)
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function rawFetchWithRetry(
  url: string,
  init: RequestInit,
  settings: Pick<AppSettings, 'apiKey'>,
  signal?: AbortSignal,
  attempts = 3,
): Promise<Response> {
  if (!settings.apiKey || !settings.apiKey.trim()) {
    throw new AiError('还没有接通 API Key。先到「我的 → 设置」填一下。', { code: 'NO_KEY', retryable: false })
  }
  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url, {
        ...init,
        signal,
        headers: { ...apiHeaders(settings.apiKey.trim()), ...(init.headers || {}) },
      })
      if (response.ok) return response
      const error = await errorFromResponse(response)
      if (!error.retryable || i === attempts - 1) throw error
      lastError = error
    } catch (err) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err
      if (err instanceof AiError && !err.retryable) throw err
      lastError = err
      if (i === attempts - 1) break
    }
    await sleep(900 * (i + 1) + Math.random() * 300, signal)
  }
  if (lastError instanceof AiError) throw lastError
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const message = lastError instanceof Error ? lastError.message : String(lastError)
  if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(message)) {
    throw new AiError('连不上 DeepSeek。看看网络是否正常，或者稍后再试。', { code: 'NETWORK', retryable: true, cause: lastError })
  }
  throw new AiError(`请求没发出去：${message.slice(0, 120)}`, { code: 'NETWORK', retryable: true, cause: lastError })
}

export function imageToApiBlock(image: AiImageInput): ApiBlock {
  const dataUrl = image.dataUrl
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl)
  if (!match) throw new AiError('这张图片的格式读不出来，换一张试试。', { code: 'BAD_IMAGE' })
  let mediaType = match[1].toLowerCase()
  if (mediaType === 'image/jpg') mediaType = 'image/jpeg'
  return {
    type: 'image',
    source: { type: 'base64', media_type: mediaType, data: match[2] },
  }
}

export function buildUserBlocks(text: string, images?: AiImageInput[]): ApiBlock[] {
  const blocks: ApiBlock[] = []
  for (const image of images ?? []) blocks.push(imageToApiBlock(image))
  const trimmed = text ?? ''
  if (trimmed.length > 0 || blocks.length === 0) blocks.push({ type: 'text', text: trimmed })
  return blocks
}

function parseSseEvents(buffer: string): { events: string[]; rest: string } {
  const events: string[] = []
  let rest = buffer
  let idx: number
  while ((idx = rest.indexOf('\n\n')) !== -1) {
    events.push(rest.slice(0, idx))
    rest = rest.slice(idx + 2)
  }
  return { events, rest }
}

function eventData(rawEvent: string): string | null {
  const lines = rawEvent.split(/\r?\n/)
  const data: string[] = []
  for (const line of lines) {
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
  }
  return data.length > 0 ? data.join('\n') : null
}

export async function streamAssistant(request: StreamRequest): Promise<StreamResult> {
  const url = messagesUrl(request.settings.baseUrl)
  const thinking = request.thinking ?? request.settings.thinking ?? 'low'
  const body: Record<string, unknown> = {
    model: request.settings.model || 'deepseek-flash',
    max_tokens: request.maxTokens ?? 4096,
    stream: true,
    messages: request.messages,
    ...thinkingBody(thinking),
  }
  if (request.system) body.system = request.system
  if (request.temperature !== undefined) body.temperature = request.temperature
  if (request.tools && request.tools.length > 0) {
    body.tools = request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.input_schema,
    }))
    if (request.toolChoice) body.tool_choice = request.toolChoice
  }

  const response = await rawFetchWithRetry(url, {
    method: 'POST',
    headers: { accept: 'text/event-stream' },
    body: JSON.stringify(body),
  }, request.settings, request.signal)
  if (!response.body) throw new AiError('DeepSeek 没有返回内容。', { code: 'EMPTY_RESPONSE' })

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  let thinkingText = ''
  let stopReason = 'end_turn'
  const usage: UsageInfo = {}
  const blocks = new Map<number, { type: string; id?: string; name?: string; text: string; json: string; input?: unknown }>()
  const ordered: number[] = []
  const toolCalls: AiToolCall[] = []

  const handleEvent = (raw: string) => {
    const data = eventData(raw)
    if (!data) return
    if (data === '[DONE]') return
    let event: Record<string, any>
    try {
      event = JSON.parse(data)
    } catch {
      return
    }
    const type = event.type
    if (type === 'error') {
      const message = event.error?.message || 'DeepSeek 返回了一个错误。'
      throw new AiError(`生成中断：${message}`, { code: 'STREAM_ERROR', retryable: false })
    }
    if (type === 'message_start') {
      const u = event.message?.usage
      if (u) {
        usage.input = u.input_tokens
        usage.cacheRead = u.cache_read_input_tokens
      }
      return
    }
    if (type === 'content_block_start') {
      const index = Number(event.index)
      const cb = (event.content_block || {}) as WireBlock
      const block = {
        type: cb.type || 'text',
        id: cb.id,
        name: cb.name,
        text: cb.type === 'text' ? cb.text || '' : cb.type === 'thinking' ? cb.thinking || '' : '',
        json: '',
        input: cb.input,
      }
      blocks.set(index, block)
      ordered.push(index)
      if (cb.type === 'tool_use') {
        // arguments arrive via input_json_delta
      }
      return
    }
    if (type === 'content_block_delta') {
      const index = Number(event.index)
      const block = blocks.get(index)
      if (!block) return
      const delta = (event.delta || {}) as WireBlock & { partial_json?: string }
      if (delta.type === 'text_delta') {
        const piece = delta.text || ''
        block.text += piece
        text += piece
        request.onText?.(piece)
      } else if (delta.type === 'thinking_delta') {
        const piece = delta.thinking || ''
        block.text += piece
        thinkingText += piece
        request.onThinking?.(piece)
      } else if (delta.type === 'input_json_delta') {
        block.json += delta.partial_json || ''
      }
      return
    }
    if (type === 'content_block_stop') {
      const index = Number(event.index)
      const block = blocks.get(index)
      if (!block) return
      if (block.type === 'tool_use') {
        let input: unknown = {}
        const rawJson = block.json || (block.input && typeof block.input === 'object' ? JSON.stringify(block.input) : '')
        try {
          input = rawJson ? JSON.parse(rawJson) : {}
        } catch {
          input = { _raw: rawJson }
        }
        const call: AiToolCall = {
          id: block.id || `call_${index}`,
          name: block.name || '',
          input,
          rawInput: rawJson,
        }
        toolCalls.push(call)
      }
      return
    }
    if (type === 'message_delta') {
      if (event.delta?.stop_reason) stopReason = event.delta.stop_reason
      if (event.usage) {
        if (typeof event.usage.output_tokens === 'number') usage.output = event.usage.output_tokens
        if (typeof event.usage.input_tokens === 'number') usage.input = event.usage.input_tokens
      }
      return
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parsed = parseSseEvents(buffer)
      buffer = parsed.rest
      for (const evt of parsed.events) handleEvent(evt)
    }
    buffer += decoder.decode()
    if (buffer.trim()) {
      for (const evt of buffer.split(/\n\n/)) handleEvent(evt)
    }
  } catch (err) {
    if (err instanceof AiError) throw err
    if (request.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err
    throw new AiError('生成到一半断了。再试一次，或者把问题拆短一点。', { code: 'STREAM_BROKEN', retryable: true, cause: err })
  }

  const assistantContent: ApiBlock[] = []
  for (const index of ordered) {
    const block = blocks.get(index)
    if (!block) continue
    if (block.type === 'text' && block.text) assistantContent.push({ type: 'text', text: block.text })
    if (block.type === 'tool_use') {
      const call = toolCalls.find((c) => c.id === block.id)
      assistantContent.push({
        type: 'tool_use',
        id: call?.id || block.id || 'call',
        name: call?.name || block.name || '',
        input: call?.input ?? {},
      })
    }
  }

  const assistantMessage: ApiMessage = { role: 'assistant', content: assistantContent }
  return {
    text,
    thinking: thinkingText,
    toolCalls,
    assistantContent,
    usage,
    stopReason,
    assistantMessage,
  }
}

export interface StructuredRequest {
  settings: Pick<AppSettings, 'apiKey' | 'baseUrl' | 'model' | 'thinking'>
  system?: string
  messages: ApiMessage[]
  tool: ToolSpec
  toolName: string
  thinking?: ThinkingOption['mode']
  maxTokens?: number
  temperature?: number
  signal?: AbortSignal
}

export interface StructuredResult<T> {
  data: T
  usage: UsageInfo
  raw: unknown
  assistantContent: ApiBlock[]
  stopReason: string
}

export async function callStructuredTool<T = Record<string, unknown>>(request: StructuredRequest): Promise<StructuredResult<T>> {
  const url = messagesUrl(request.settings.baseUrl)
  const thinking = request.thinking ?? request.settings.thinking ?? 'low'
  const body: Record<string, unknown> = {
    model: request.settings.model || 'deepseek-flash',
    max_tokens: request.maxTokens ?? 8192,
    stream: false,
    messages: request.messages,
    tools: [{
      name: request.tool.name,
      description: request.tool.description,
      input_schema: request.tool.input_schema,
    }],
    tool_choice: { type: 'tool', name: request.toolName },
    ...thinkingBody(thinking),
  }
  if (request.system) body.system = request.system
  if (request.temperature !== undefined) body.temperature = request.temperature

  let lastError: unknown
  let tokenBudget = request.maxTokens ?? 8192
  for (let attempt = 0; attempt < 2; attempt++) {
    body.max_tokens = tokenBudget
    try {
      const response = await rawFetchWithRetry(url, {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: JSON.stringify(body),
      }, request.settings, request.signal)
      const payload = (await response.json()) as {
        content?: Array<{ type?: string; id?: string; name?: string; input?: unknown; text?: string }>
        stop_reason?: string
        usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number }
      }
      const content = payload.content || []
      if (payload.stop_reason === 'max_tokens') {
        throw new AiError('这次输出太长，被截断了。我正在用更大的上限重试。', { code: 'TRUNCATED', retryable: true })
      }
      const toolUse = content.find((block) => block.type === 'tool_use')
      if (!toolUse) {
        const text = content.filter((b) => b.type === 'text').map((b) => b.text || '').join('')
        if (!text) throw new AiError('模型没有按要求返回结构化结果。', { code: 'EMPTY_TOOL', retryable: true })
        // Some models occasionally answer with JSON text even when forced; try to salvage it.
        const match = /\{[\s\S]*\}/.exec(text)
        if (match) {
          try {
            return {
              data: JSON.parse(match[0]) as T,
              usage: {
                input: payload.usage?.input_tokens,
                output: payload.usage?.output_tokens,
                cacheRead: payload.usage?.cache_read_input_tokens,
              },
              raw: payload,
              assistantContent: [{ type: 'text', text }],
              stopReason: payload.stop_reason || 'end_turn',
            }
          } catch {
            // fall through
          }
        }
        throw new AiError('模型没有按要求返回结构化结果，再试一次。', { code: 'EMPTY_TOOL', retryable: true })
      }
      return {
        data: (toolUse.input ?? {}) as T,
        usage: {
          input: payload.usage?.input_tokens,
          output: payload.usage?.output_tokens,
          cacheRead: payload.usage?.cache_read_input_tokens,
        },
        raw: payload,
        assistantContent: [{ type: 'tool_use', id: toolUse.id || 'call', name: toolUse.name || request.toolName, input: toolUse.input }],
        stopReason: payload.stop_reason || 'tool_use',
      }
    } catch (err) {
      lastError = err
      if (request.signal?.aborted) throw err
      if (err instanceof AiError && !err.retryable) throw err
      if (attempt === 0) {
        tokenBudget = Math.min(32000, tokenBudget * 2)
        await sleep(1100 + Math.random() * 400, request.signal)
      }
    }
  }
  if (lastError instanceof AiError) throw lastError
  throw new AiError('这次没生成成功，稍后再试。', { code: 'FAILED', cause: lastError })
}

export interface SearchResult {
  title: string
  url: string
  snippet: string
  site?: string
  publishedAt?: string
}

export interface WebSearchResponse {
  query: string
  results: SearchResult[]
}

export function cleanSearchUrl(raw: string): string {
  try {
    const url = new URL(raw)
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key) || key === '_contentOnly') url.searchParams.delete(key)
    }
    return url.toString()
  } catch {
    return raw
  }
}

export async function searchWeb(
  query: string,
  settings: Pick<AppSettings, 'apiKey' | 'baseUrl' | 'model'>,
  options: { maxUses?: number; signal?: AbortSignal } = {},
): Promise<WebSearchResponse> {
  const url = messagesUrl(settings.baseUrl)
  const body = {
    model: settings.model || 'deepseek-flash',
    max_tokens: 1200,
    stream: false,
    thinking: { type: 'disabled' },
    messages: [{ role: 'user', content: [{ type: 'text', text: `Perform a web search for the query: ${query}` }] }],
    tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: options.maxUses ?? 2 }],
  }
  const response = await rawFetchWithRetry(url, {
    method: 'POST',
    headers: { accept: 'application/json' },
    body: JSON.stringify(body),
  }, settings, options.signal)
  const payload = (await response.json()) as {
    content?: Array<{
      type?: string
      content?: Array<{ type?: string; title?: string; url?: string; snippet?: string; page_age?: string; site_name?: string }>
    }>
  }
  const results: SearchResult[] = []
  const seen = new Set<string>()
  for (const block of payload.content || []) {
    if (block.type !== 'web_search_tool_result') continue
    for (const item of block.content || []) {
      if (item.type !== 'web_search_result' || !item.url) continue
      const clean = cleanSearchUrl(item.url)
      if (seen.has(clean)) continue
      seen.add(clean)
      results.push({
        title: item.title || clean,
        url: clean,
        snippet: (item.snippet || '').trim().slice(0, 500),
        site: item.site_name,
        publishedAt: item.page_age || undefined,
      })
    }
  }
  return { query, results }
}

export async function testConnection(settings: Pick<AppSettings, 'apiKey' | 'baseUrl' | 'model'>): Promise<{ ok: boolean; message: string }> {
  try {
    const response = await fetch(messagesUrl(settings.baseUrl), {
      method: 'POST',
      headers: apiHeaders(settings.apiKey.trim()),
      body: JSON.stringify({
        model: settings.model || 'deepseek-flash',
        max_tokens: 8,
        stream: false,
        thinking: { type: 'disabled' },
        messages: [{ role: 'user', content: '只回复：通' }],
      }),
    })
    if (response.ok) return { ok: true, message: '接通了。电台有信号。' }
    const err = await errorFromResponse(response)
    return { ok: false, message: err.message }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : '没连上。' }
  }
}

export function isAbortError(err: unknown): boolean {
  return !!err && ((err instanceof DOMException && err.name === 'AbortError') || (err instanceof Error && err.name === 'AbortError'))
}

export function friendlyAiError(err: unknown): string {
  if (err instanceof AiError) return err.message
  if (isAbortError(err)) return '已停止。'
  if (err instanceof Error) return err.message || '出了点问题。'
  return '出了点问题。'
}

export function estimateTokens(text: string): number {
  // Rough CJK + Latin estimate, good enough for a context guard.
  let cjk = 0
  let other = 0
  for (const ch of text) {
    if (/[\u3400-\u9fff\uf900-\ufaff]/.test(ch)) cjk++
    else other++
  }
  return Math.ceil(cjk * 0.75 + other / 3.6)
}

export function usageSummary(usage?: UsageInfo | null): string {
  if (!usage) return ''
  const input = usage.input ?? 0
  const output = usage.output ?? 0
  if (!input && !output) return ''
  return `${input.toLocaleString()} 入 / ${output.toLocaleString()} 出`
}
