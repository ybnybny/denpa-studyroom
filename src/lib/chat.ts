import { db, getSettings, uid } from './db'
import { todayStr, formatCN } from './dates'
import {
  buildUserBlocks,
  friendlyAiError,
  isAbortError,
  streamAssistant,
  type ApiBlock,
  type ApiMessage,
} from './ai'
import {
  addGradingReviewItems,
  generateNoteFromConversation,
  gradeHomework,
  gradingPlainText,
  gradingSummaryForAI,
} from './notes'
import { buildChatSystem } from './prompts'
import { referenceFooterFor } from './references'
import { getChatContext } from './context'
import { CHAT_TOOLS, executeChatTool, toolStatusLine } from './tools'
import { awardXp, checkAchievements } from './progression'
import { emit, toast } from './bus'
import type {
  BranchContext,
  ChatMessage,
  ChatMode,
  Conversation,
  GradingResult,
  ImageAttachment,
  SeedMessage,
  ToolEvent,
  UsageInfo,
  UsageInfo as Usage,
} from './types'

export class ChatError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ChatError'
    this.code = code
  }
}

const autoNoteInFlight = new Set<string>()

function titlesFromText(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return '新对话'
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean
}

function snippetTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > 20 ? `${clean.slice(0, 20)}…` : clean || '这段内容'
}

export async function createConversation(input: { mode?: ChatMode; title?: string } = {}): Promise<Conversation> {
  const now = Date.now()
  const settings = await getSettings()
  const mode = input.mode || settings.defaultChatMode || 'guide'
  const convo: Conversation = {
    id: uid('conv'),
    title: input.title || (mode === 'grade' ? `作业批改 · ${formatCN(todayStr(), false)}` : '新对话'),
    mode,
    createdAt: now,
    updatedAt: now,
    archived: false,
    lastMessage: '',
    messageCount: 0,
    messagesSinceNote: 0,
    noteCount: 0,
  }
  await db.conversations.put(convo)
  emit('data-changed', { table: 'conversations' })
  return convo
}

export async function setConversationMode(id: string, mode: ChatMode): Promise<void> {
  await db.conversations.update(id, { mode, updatedAt: Date.now() })
  emit('data-changed', { table: 'conversations' })
}

export async function renameConversation(id: string, title: string): Promise<void> {
  const clean = title.trim().slice(0, 60)
  if (!clean) return
  await db.conversations.update(id, { title: clean, updatedAt: Date.now() })
  emit('data-changed', { table: 'conversations' })
}

export async function archiveConversation(id: string): Promise<void> {
  const conv = await db.conversations.get(id)
  if (!conv) return
  await db.conversations.update(id, { archived: true, archivedAt: Date.now(), updatedAt: Date.now() })
  emit('data-changed', { table: 'conversations' })
  const settings = await getSettings()
  if (settings.autoNote && conv.messagesSinceNote >= 2) {
    void runAutoNote(id, settings)
  }
}

export async function unarchiveConversation(id: string): Promise<void> {
  await db.conversations.update(id, { archived: false, archivedAt: undefined, updatedAt: Date.now() })
  emit('data-changed', { table: 'conversations' })
}

export async function deleteConversation(id: string): Promise<void> {
  await db.transaction('rw', [db.conversations, db.messages], async () => {
    await db.messages.where('conversationId').equals(id).delete()
    await db.conversations.delete(id)
  })
  emit('data-changed', { table: 'conversations' })
}

export async function deleteAllArchivedConversations(): Promise<number> {
  // IndexedDB booleans cannot be indexed as keys, so filter the table directly.
  const list = (await db.conversations.toArray()).filter((c) => c.archived)
  for (const conv of list) await deleteConversation(conv.id)
  return list.length
}

export async function createBranch(input: {
  conversationId: string
  messageId: string
  selectedText: string
  wholeMessage?: boolean
}): Promise<Conversation> {
  const parent = await db.conversations.get(input.conversationId)
  if (!parent) throw new ChatError('NO_CONVERSATION', '找不到原对话。')
  const messages = await db.messages.where('conversationId').equals(input.conversationId).sortBy('createdAt')
  const targetIndex = messages.findIndex((m) => m.id === input.messageId)
  if (targetIndex < 0) throw new ChatError('NO_MESSAGE', '找不到要分支的那条回复。')
  const target = messages[targetIndex]
  const selected = (input.selectedText || '').trim()
  if (!selected) throw new ChatError('NO_SELECTION', '先选中一段内容。')
  const seedFromParent: SeedMessage[] = []
  for (const m of messages.slice(0, targetIndex + 1).slice(-8)) {
    if (m.kind === 'error') continue
    let content = m.content
    if (m.kind === 'grading' && m.grading) content = gradingPlainText(m.grading)
    if (!content.trim()) continue
    seedFromParent.push({ role: m.role, content: content.slice(0, 4000) })
  }
  const parentSeed = (parent.branchSeed || []).slice(-4)
  const seed: SeedMessage[] = [...parentSeed, ...seedFromParent]
  const now = Date.now()
  const branch: BranchContext = {
    sourceConversationId: parent.id,
    sourceConversationTitle: parent.title,
    sourceMessageId: target.id,
    selectedText: selected.slice(0, 5000),
    wholeMessage: !!input.wholeMessage,
    createdAt: now,
  }
  const convo: Conversation = {
    id: uid('conv'),
      title: `分支 · ${snippetTitle(selected)}`,
    mode: parent.mode === 'grade' ? 'direct' : parent.mode,
    createdAt: now,
    updatedAt: now,
    archived: false,
    branch,
    branchSeed: seed,
    lastMessage: '',
    messageCount: 0,
    messagesSinceNote: 0,
    noteCount: 0,
  }
  await db.conversations.put(convo)
  emit('data-changed', { table: 'conversations' })
  return convo
}

function pushApiMessage(messages: ApiMessage[], role: 'user' | 'assistant', blocks: ApiBlock[]): void {
  if (blocks.length === 0) return
  const last = messages.at(-1)
  if (last && last.role === role) {
    last.content.push(...blocks)
  } else {
    messages.push({ role, content: [...blocks] })
  }
}

export function buildHistoryMessages(conversation: Conversation, messages: ChatMessage[], upToId?: string): ApiMessage[] {
  const out: ApiMessage[] = []
  for (const seed of conversation.branchSeed || []) {
    if (!seed.content.trim()) continue
    pushApiMessage(out, seed.role, [{ type: 'text', text: seed.content }])
  }
  for (const message of messages) {
    if (message.kind === 'error') continue
    if (upToId && message.id === upToId) {
      // inclusive
    }
    if (message.role === 'user') {
      const images = (message.attachments || []).map((a) => ({ dataUrl: a.dataUrl }))
      const blocks = buildUserBlocks(message.content || (images.length ? '（图片）' : ''), images)
      pushApiMessage(out, 'user', blocks)
    } else {
      let text = message.content
      if (message.kind === 'grading' && message.grading) text = gradingPlainText(message.grading)
      if (!text.trim()) continue
      pushApiMessage(out, 'assistant', [{ type: 'text', text: text.slice(0, 30000) }])
    }
    if (upToId && message.id === upToId) break
  }
  return out
}

function deriveTitle(conversation: Conversation, firstUser: ChatMessage | undefined, text: string, hasImages: boolean): string {
  if (conversation.title && conversation.title !== '新对话') return conversation.title
  if (text.trim()) return titlesFromText(text)
  if (hasImages) return `作业批改 · ${formatCN(todayStr(), false)}`
  return firstUser?.content ? titlesFromText(firstUser.content) : '新对话'
}

export interface ChatCallbacks {
  onText?: (text: string) => void
  onThinking?: (active: boolean) => void
  onStatus?: (status: string) => void
  onToolStart?: (name: string, input: unknown) => void
  onToolDone?: (event: ToolEvent) => void
}

function emptyUsage(): Usage {
  return { input: 0, output: 0, cacheRead: 0 }
}

function addUsage(total: Usage, part: UsageInfo | undefined): void {
  if (!part) return
  total.input = (total.input || 0) + (part.input || 0)
  total.output = (total.output || 0) + (part.output || 0)
  total.cacheRead = (total.cacheRead || 0) + (part.cacheRead || 0)
}

async function addUserMessage(conversation: Conversation, text: string, images: ImageAttachment[], mode: ChatMode): Promise<ChatMessage[]> {
  const now = Date.now()
  const message: ChatMessage = {
    id: uid('msg'),
    conversationId: conversation.id,
    role: 'user',
    content: text,
    mode,
    kind: 'text',
    attachments: images.length ? images : undefined,
    createdAt: now,
  }
  await db.messages.put(message)
  const all = await db.messages.where('conversationId').equals(conversation.id).sortBy('createdAt')
  const title = deriveTitle(conversation, all.find((m) => m.role === 'user'), text, images.length > 0)
  await db.conversations.update(conversation.id, {
    title,
    archived: false,
    archivedAt: undefined,
    lastMessage: text || (images.length ? '[图片]' : ''),
    messageCount: (conversation.messageCount || 0) + 1,
    updatedAt: now,
  })
  emit('data-changed', { table: 'messages' })
  return all
}

async function saveAssistantMessage(
  conversation: Conversation,
  message: Omit<ChatMessage, 'id' | 'conversationId' | 'role' | 'createdAt'>,
  bumpNoteCounter = true,
): Promise<ChatMessage> {
  const now = Date.now()
  const full: ChatMessage = {
    ...message,
    id: uid('msg'),
    conversationId: conversation.id,
    role: 'assistant',
    createdAt: now,
  }
  await db.messages.put(full)
  const fresh = await db.conversations.get(conversation.id)
  await db.conversations.update(conversation.id, {
    lastMessage: (full.content || full.grading?.overall || '').replace(/\s+/g, ' ').slice(0, 80),
    messageCount: (fresh?.messageCount || conversation.messageCount || 0) + 1,
    messagesSinceNote: bumpNoteCounter ? (fresh?.messagesSinceNote ?? conversation.messagesSinceNote ?? 0) + 1 : (fresh?.messagesSinceNote ?? conversation.messagesSinceNote ?? 0),
    updatedAt: now,
  })
  emit('data-changed', { table: 'messages' })
  return full
}

async function runAutoNote(conversationId: string, settings: Awaited<ReturnType<typeof getSettings>>): Promise<void> {
  if (autoNoteInFlight.has(conversationId)) return
  autoNoteInFlight.add(conversationId)
  try {
    const note = await generateNoteFromConversation(conversationId, { mode: 'auto', settings })
    emit('toast', {
      text: `笔记整理好了：《${note.title}》`,
      kind: 'success',
      actionLabel: '查看',
      onAction: () => { window.location.hash = `#/notes/${note.id}` },
      duration: 6000,
    })
  } catch {
    // Auto-notes are a convenience; never interrupt studying with a failure toast.
  } finally {
    autoNoteInFlight.delete(conversationId)
  }
}

export async function maybeAutoNote(conversationId: string): Promise<void> {
  const settings = await getSettings()
  if (!settings.autoNote) return
  const conv = await db.conversations.get(conversationId)
  if (!conv) return
  const messages = await db.messages.where('conversationId').equals(conversationId).toArray()
  const assistantCount = messages.filter((m) => m.role === 'assistant' && m.content.trim()).length
  if (conv.messagesSinceNote < 3 || assistantCount < 3) return
  void runAutoNote(conversationId, settings)
}

export async function generateNoteNow(conversationId: string): Promise<void> {
  const settings = await getSettings()
  const note = await generateNoteFromConversation(conversationId, { mode: 'manual', settings })
  emit('toast', {
    text: `笔记整理好了：《${note.title}》`,
    kind: 'success',
    actionLabel: '查看',
    onAction: () => { window.location.hash = `#/notes/${note.id}` },
    duration: 6000,
  })
}

async function sendGradingMessage(args: {
  conversation: Conversation
  settings: Awaited<ReturnType<typeof getSettings>>
  text: string
  images: ImageAttachment[]
  messages: ChatMessage[]
  callbacks: ChatCallbacks
  signal?: AbortSignal
  mode: ChatMode
}): Promise<ChatMessage> {
  const { conversation, settings, text, images, callbacks, signal, mode } = args
      callbacks.onStatus?.('正在批改作业……')
  const grading = await gradeHomework({ images: images.map((i) => i.dataUrl), text, settings, signal })
  const assistantId = uid('msg')
  let reviewAdded = 0
  try {
    const items = await addGradingReviewItems(grading, assistantId)
    reviewAdded = items.length
  } catch {
    reviewAdded = 0
  }
  const finalGrading: GradingResult = { ...grading, reviewAdded }
  const message = await saveAssistantMessage(conversation, {
    content: gradingPlainText(finalGrading),
    mode,
    kind: 'grading',
    grading: finalGrading,
    model: settings.model,
  })
  await awardXp(15, '批改作业')
  await checkAchievements()
  callbacks.onStatus?.('')
  if (reviewAdded > 0) {
    emit('toast', { text: `已把 ${reviewAdded} 道错题放进复习`, kind: 'success' })
  }
  return message
}

export async function sendChatMessage(input: {
  conversationId: string
  text: string
  images?: ImageAttachment[]
  callbacks?: ChatCallbacks
  signal?: AbortSignal
}): Promise<{ message?: ChatMessage; error?: string }> {
  const conversation = await db.conversations.get(input.conversationId)
  if (!conversation) throw new ChatError('NO_CONVERSATION', '找不到这段对话。')
  const settings = await getSettings()
  if (!settings.apiKey.trim()) {
    throw new ChatError('NO_KEY', '还没有接通 API Key。先到「我的 → 设置」里填一下。')
  }
  const callbacks = input.callbacks || {}
  const text = (input.text || '').trim()
  const images = input.images || []
  if (!text && images.length === 0) return {}
  const mode = conversation.mode
  const messages = await addUserMessage(conversation, text, images, mode)
  const lastGrading = [...messages].reverse().find((m) => m.role === 'assistant' && m.grading)
  const hasGrading = !!lastGrading
  const shouldGrade = mode === 'grade' && (images.length > 0 || !hasGrading)
  let assistantMessage: ChatMessage | undefined
  try {
    if (shouldGrade) {
      assistantMessage = await sendGradingMessage({ conversation, settings, text, images, messages, callbacks, signal: input.signal, mode })
      await maybeAutoNote(conversation.id)
      return { message: assistantMessage }
    }

    const ctx = await getChatContext(settings)
    const system = buildChatSystem(ctx, mode, conversation.branch, {
      gradingSummary: mode === 'grade' && lastGrading?.grading ? gradingSummaryForAI(lastGrading.grading) : undefined,
    })
    const apiMessages = buildHistoryMessages(conversation, messages)
    const tools = CHAT_TOOLS
    const usage = emptyUsage()
    const toolEvents: ToolEvent[] = []
    const textParts: string[] = []
    let finalText = ''
    let iterations = 0
    const maxIterations = 6

    while (iterations < maxIterations) {
      iterations++
      callbacks.onThinking?.(false)
      let turnText = ''
      let currentToolCall: { name: string; input: unknown } | null = null
      const result = await streamAssistant({
        settings,
        system,
        messages: apiMessages,
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema })),
        toolChoice: { type: 'auto' },
        thinking: settings.thinking || 'low',
        maxTokens: 4096,
        signal: input.signal,
        onText: (delta) => {
          turnText += delta
          callbacks.onText?.([...textParts, turnText.trim()].filter(Boolean).join('\n\n'))
        },
        onThinking: (delta) => {
          callbacks.onThinking?.(true)
      if (delta) callbacks.onStatus?.('正在思考……')
        },
      })
      addUsage(usage, result.usage)
      callbacks.onThinking?.(false)
      if (turnText.trim()) textParts.push(turnText.trim())
      if (result.toolCalls.length === 0) {
        break
      }
      // Keep the assistant turn (including tool_use blocks) and append real tool results.
      apiMessages.push(result.assistantMessage)
      const toolResultBlocks: ApiBlock[] = []
      for (const call of result.toolCalls) {
        currentToolCall = { name: call.name, input: call.input }
        callbacks.onStatus?.(toolStatusLine(call.name))
        callbacks.onToolStart?.(call.name, call.input)
        const executed = await executeChatTool(call.name, call.input, {
          conversationId: conversation.id,
          conversationTitle: conversation.title,
          settings,
          signal: input.signal,
        })
        const event: ToolEvent = {
          id: call.id || uid('tool'),
          name: executed.name,
          input: executed.input,
          result: executed.result,
          status: executed.status,
          error: executed.error,
          summary: executed.summary,
          undo: executed.undo,
          createdAt: Date.now(),
        }
        toolEvents.push(event)
        callbacks.onToolDone?.(event)
        const payload = executed.status === 'error'
          ? { ok: false, error: executed.error || '操作失败' }
          : executed.result ?? { ok: true, summary: executed.summary }
        toolResultBlocks.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: JSON.stringify(payload).slice(0, 16000),
          ...(executed.status === 'error' ? { is_error: true } : {}),
        })
      }
      apiMessages.push({ role: 'user', content: toolResultBlocks })
      callbacks.onStatus?.('正在整理回答……')
      currentToolCall = null
      void currentToolCall
    }
    finalText = textParts.join('\n\n').trim()
    if (iterations >= maxIterations && !finalText) {
      throw new ChatError('TOO_MANY_TOOLS', '这次操作步骤太多，先停一下。可以拆成两句话再说。')
    }
    if (!finalText.trim()) {
      if (toolEvents.length > 0) {
        finalText = toolEvents.map((e) => e.summary || (e.status === 'error' ? e.error : '')).filter(Boolean).join('\n')
      } else {
        finalText = ''
      }
    }
    if (!finalText.trim()) {
      throw new ChatError('EMPTY_REPLY', '这次没有生成回答。再问一次。')
    }
    if (mode !== 'grade' && images.length === 0) {
      finalText = finalText.trim() + referenceFooterFor(text, finalText)
    }
    assistantMessage = await saveAssistantMessage(conversation, {
      content: finalText.trim(),
      mode,
      kind: 'text',
      toolEvents: toolEvents.length ? toolEvents : undefined,
      usage: (usage.input || usage.output) ? usage : undefined,
      model: settings.model,
    })
    if (text.length >= 8 || images.length > 0) {
      await awardXp(2, '提问')
    }
    await maybeAutoNote(conversation.id)
    callbacks.onStatus?.('')
    return { message: assistantMessage }
  } catch (err) {
    if (isAbortError(err)) {
      callbacks.onStatus?.('')
      if (assistantMessage) return { message: assistantMessage }
      return { error: '已停止。' }
    }
    const friendly = friendlyAiError(err)
    callbacks.onStatus?.('')
    // Save a visible error so the conversation never silently eats a message.
    try {
      const errorMessage = await saveAssistantMessage(conversation, {
        content: '',
        mode,
        kind: 'error',
        error: friendly,
        model: settings.model,
      }, false)
      void errorMessage
    } catch {
      // ignore persistence failure
    }
    throw new ChatError('SEND_FAILED', friendly)
  }
}

export async function retryLastError(conversationId: string): Promise<{ message?: ChatMessage; error?: string }> {
  const convo = await db.conversations.get(conversationId)
  if (!convo) throw new ChatError('NO_CONVERSATION', '找不到这段对话。')
  const messages = await db.messages.where('conversationId').equals(conversationId).sortBy('createdAt')
  const lastError = [...messages].reverse().find((m) => m.kind === 'error')
  if (!lastError) return {}
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  if (!lastUser || lastUser.createdAt > lastError.createdAt) return {}
  // Remove the failed exchange and re-send the last user message.
  await db.messages.delete(lastError.id)
  await db.messages.delete(lastUser.id)
  await db.conversations.update(conversationId, {
    messageCount: Math.max(0, (convo.messageCount || 2) - 2),
    lastMessage: lastUser.content || '[图片]',
    updatedAt: Date.now(),
  })
  emit('data-changed', { table: 'messages' })
  return sendChatMessage({
    conversationId,
    text: lastUser.content,
    images: lastUser.attachments,
  })
}

export async function sendMessageAsNewConversation(input: {
  mode: ChatMode
  text: string
  images?: ImageAttachment[]
  title?: string
}): Promise<Conversation> {
  const convo = await createConversation({ mode: input.mode, title: input.title })
  if (!input.text.trim() && (!input.images || input.images.length === 0)) return convo
  await sendChatMessage({ conversationId: convo.id, text: input.text, images: input.images })
  return convo
}
