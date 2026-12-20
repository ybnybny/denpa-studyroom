import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Camera,
  Code2,
  GitBranch,
  Image as ImageIcon,
  MoreHorizontal,
  NotebookPen,
  SendHorizontal,
  Sigma,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import {
  archiveConversation,
  createBranch,
  deleteConversation,
  generateNoteNow,
  renameConversation,
  sendChatMessage,
  setConversationMode,
  unarchiveConversation,
  type ChatCallbacks,
} from '../lib/chat'
import { applyUndo } from '../lib/actions'
import { compressImageFile, copyToClipboard } from '../lib/media'
import { toast } from '../lib/bus'
import { formatTimestamp } from '../lib/dates'
import { MODE_META, STATES } from '../data/content'
import { Markdown } from '../components/Markdown'
import { RadioMascot } from '../components/Mascot'
import { ChatImageGrid, GradingCard, MessageFoot, ToolEvents } from '../components/ChatParts'
import {
  Button,
  ConfirmDialog,
  IconButton,
  Modal,
  Segmented,
  Spinner,
} from '../components/ui'
import type { ChatMessage, ChatMode, ImageAttachment, ToolEvent } from '../lib/types'

const SUGGESTIONS: Record<Exclude<ChatMode, 'grade'>, string[]> = {
  guide: [
    '这个概念我没懂，带我想一遍。',
    '这道题我卡住了，先别给答案，给我一点提示。',
    '我觉得我的思路有问题，帮我找找从哪一步开始偏的。',
    '帮我把这个知识点拆成三步来理解。',
  ],
  direct: [
    '直接告诉我这道题怎么做，先给答案。',
    '用最短的话讲清这个概念，配一个例子。',
    '这段代码哪里错了？直接说改法。',
    '把这一段教材翻译成人话。',
  ],
}

function toolFromLive(name: string, input: unknown): ToolEvent {
  return {
    id: `live_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    input,
    status: 'running',
    createdAt: Date.now(),
  }
}

export function ChatDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { settings, pushToast } = useApp()

  const data = useLiveQuery(async () => {
    if (!id) return null
    const conversation = await db.conversations.get(id)
    if (!conversation) return null
    const messages = await db.messages.where('conversationId').equals(id).sortBy('createdAt')
    return { conversation, messages }
  }, [id])

  const conversation = data?.conversation
  const messages = data?.messages || []
  const mode: ChatMode = conversation?.mode || 'guide'

  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<ImageAttachment[]>([])
  const [compressing, setCompressing] = useState(false)
  const [sending, setSending] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [thinking, setThinking] = useState(false)
  const [status, setStatus] = useState('')
  const [liveTools, setLiveTools] = useState<ToolEvent[]>([])
  const [selection, setSelection] = useState<{ text: string; messageId: string } | null>(null)
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const [noteBusy, setNoteBusy] = useState(false)
  const [undoneIds, setUndoneIds] = useState<Set<string>>(new Set())

  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const pickHandled = useRef(false)

  const scrollToBottom = useCallback((force = false) => {
    const el = scrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    if (force || distance < 320) {
      window.requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
      })
    }
  }, [])

  useEffect(() => {
    scrollToBottom(true)
  }, [id, scrollToBottom])

  useEffect(() => {
    scrollToBottom(sending)
  }, [messages.length, streamingText, status, sending, liveTools.length, scrollToBottom])

  useEffect(() => {
    if (!data?.conversation || pickHandled.current) return
    if (searchParams.get('pick') === '1') {
      pickHandled.current = true
      setPhotoMenuOpen(true)
      setSearchParams({}, { replace: true })
    }
  }, [data?.conversation, searchParams, setSearchParams])

  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) {
      window.setTimeout(() => textareaRef.current?.focus(), 80)
    }
  }, [id])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [text])

  useEffect(() => {
    if (!conversation) return
    setTitleDraft(conversation.title)
  }, [conversation?.id, conversation?.title])

  useEffect(() => {
    let timer = 0
    const readSelection = () => {
      const sel = window.getSelection()
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        setSelection(null)
        return
      }
      const value = sel.toString().trim()
      if (value.length < 2) {
        setSelection(null)
        return
      }
      const container = messagesRef.current
      if (!container) return
      const anchor = sel.anchorNode
      const focus = sel.focusNode
      if (!anchor || !focus) {
        setSelection(null)
        return
      }
      const anchorEl = anchor.nodeType === Node.TEXT_NODE ? anchor.parentElement : anchor as HTMLElement
      const focusEl = focus.nodeType === Node.TEXT_NODE ? focus.parentElement : focus as HTMLElement
      if (!anchorEl || !focusEl || !container.contains(anchorEl) || !container.contains(focusEl)) {
        setSelection(null)
        return
      }
      const anchorMsg = anchorEl.closest('[data-message-id]') as HTMLElement | null
      const focusMsg = focusEl.closest('[data-message-id]') as HTMLElement | null
      if (!anchorMsg || !focusMsg || anchorMsg !== focusMsg) {
        setSelection(null)
        return
      }
      if (anchorMsg.getAttribute('data-message-role') !== 'assistant') {
        setSelection(null)
        return
      }
      const messageId = anchorMsg.getAttribute('data-message-id') || ''
      if (!messageId) {
        setSelection(null)
        return
      }
      setSelection({ text: value.slice(0, 4000), messageId })
    }
    const handler = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(readSelection, 140)
    }
    document.addEventListener('selectionchange', handler)
    return () => {
      document.removeEventListener('selectionchange', handler)
      window.clearTimeout(timer)
    }
  }, [conversation?.id])

  const handleFiles = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (images.length === 0) {
      if (files.length > 0) pushToast({ text: '只能发图片。PDF 请到“翻译”里处理。', kind: 'warn' })
      return
    }
    const remaining = 4 - attachments.length
    if (remaining <= 0) {
      pushToast({ text: '一次最多 4 张图。', kind: 'warn' })
      return
    }
    const picked = images.slice(0, remaining)
    if (images.length > remaining) pushToast({ text: `只加了前 ${remaining} 张，一次最多 4 张。`, kind: 'info' })
    setCompressing(true)
    try {
      const next: ImageAttachment[] = []
      for (const file of picked) {
        try {
          next.push(await compressImageFile(file))
        } catch (err) {
          pushToast({ text: err instanceof Error ? err.message : '这张图片没处理成功。', kind: 'error' })
        }
      }
      if (next.length) setAttachments((list) => [...list, ...next].slice(0, 4))
    } finally {
      setCompressing(false)
    }
  }

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    setPhotoMenuOpen(false)
    await handleFiles(files)
  }

  const onPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
    if (files.length > 0) {
      e.preventDefault()
      await handleFiles(files)
    }
  }

  const insertSnippet = (before: string, after = '', placeholder = '') => {
    const el = textareaRef.current
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    const selected = text.slice(start, end)
    const body = selected || placeholder
    const next = `${text.slice(0, start)}${before}${body}${after}${text.slice(end)}`
    setText(next)
    window.requestAnimationFrame(() => {
      const target = textareaRef.current
      if (!target) return
      target.focus()
      const cursorStart = start + before.length
      target.setSelectionRange(cursorStart, cursorStart + body.length)
    })
  }

  const send = async () => {
    if (sending) {
      abortRef.current?.abort()
      return
    }
    if (!conversation || compressing) return
    const content = text.trim()
    if (!content && attachments.length === 0) return
    const images = attachments
    setText('')
    setAttachments([])
    setSelection(null)
    setSending(true)
    setStreamingText('')
    setThinking(false)
    setStatus('')
    setLiveTools([])
    const controller = new AbortController()
    abortRef.current = controller
    const callbacks: ChatCallbacks = {
      onText: (value) => {
        setStreamingText(value)
        setStatus('')
        setThinking(false)
      },
      onThinking: (active) => {
        setThinking(active)
        if (active) setStatus('小灯在想一想……')
      },
      onStatus: (value) => setStatus(value),
      onToolStart: (name, input) => {
        setLiveTools((list) => [...list, toolFromLive(name, input)])
      },
      onToolDone: (event) => {
        setLiveTools((list) => {
          const withoutPlaceholder = list.filter((item) => !(item.name === event.name && item.status === 'running'))
          return [...withoutPlaceholder, event]
        })
      },
    }
    try {
      const result = await sendChatMessage({
        conversationId: conversation.id,
        text: content,
        images,
        callbacks,
        signal: controller.signal,
      })
      if (result.error === '已停止。') pushToast({ text: '已停止。你说到哪算哪。', kind: 'info' })
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '这次没发出去。', kind: 'error', duration: 5000 })
    } finally {
      abortRef.current = null
      setSending(false)
      setStreamingText('')
      setThinking(false)
      setStatus('')
      setLiveTools([])
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      const fine = window.matchMedia('(pointer: fine)').matches
      // Inside a fenced code block, Enter should always insert a newline;
      // send-on-Enter outside code is only for mouse/keyboard devices.
      const cursor = e.currentTarget.selectionStart ?? text.length
      const before = text.slice(0, cursor)
      const insideFence = ((before.match(/```/g) || []).length % 2) === 1
      if (fine && !insideFence) {
        e.preventDefault()
        void send()
      }
    }
  }

  const changeMode = async (next: ChatMode) => {
    if (!conversation || sending) return
    await setConversationMode(conversation.id, next)
    if (next === 'grade' && messages.length === 0) setPhotoMenuOpen(true)
  }

  const copy = async (content: string) => {
    const ok = await copyToClipboard(content)
    pushToast({ text: ok ? '复制了。' : '没复制上，手动选一下吧。', kind: ok ? 'success' : 'warn', duration: 1600 })
  }

  const branchWhole = async (message: ChatMessage) => {
    if (!conversation) return
    if (!message.content.trim()) return
    try {
      const branch = await createBranch({
        conversationId: conversation.id,
        messageId: message.id,
        selectedText: message.content,
        wholeMessage: true,
      })
      navigate(`/chat/${branch.id}`)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '没开成分支。', kind: 'error' })
    }
  }

  const branchSelection = async () => {
    if (!conversation || !selection) return
    try {
      const branch = await createBranch({
        conversationId: conversation.id,
        messageId: selection.messageId,
        selectedText: selection.text,
        wholeMessage: false,
      })
      setSelection(null)
      window.getSelection()?.removeAllRanges()
      navigate(`/chat/${branch.id}`)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '没开成分支。', kind: 'error' })
    }
  }

  const handleUndo = async (event: ToolEvent) => {
    if (!event.undo) return
    try {
      await applyUndo(event.undo)
      setUndoneIds((prev) => new Set(prev).add(event.id))
      pushToast({ text: '撤销了。', kind: 'success' })
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '撤销没成功。', kind: 'error' })
    }
  }

  const handleNote = async () => {
    if (!conversation || noteBusy) return
    setNoteBusy(true)
    try {
      await generateNoteNow(conversation.id)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '笔记没整理出来。', kind: 'error' })
    } finally {
      setNoteBusy(false)
    }
  }

  const saveTitle = async () => {
    if (!conversation) return
    await renameConversation(conversation.id, titleDraft)
    setMenuOpen(false)
    pushToast({ text: '标题改好了。', kind: 'success' })
  }

  const doArchive = async () => {
    if (!conversation) return
    setBusy(true)
    try {
      if (conversation.archived) {
        await unarchiveConversation(conversation.id)
        toast('回到列表了。', 'success')
        setConfirm(null)
        setMenuOpen(false)
      } else {
        await archiveConversation(conversation.id)
        toast('归档了。想找的时候能在“已归档”里翻到。', 'success')
        setConfirm(null)
        setMenuOpen(false)
        navigate('/chat')
      }
    } finally {
      setBusy(false)
    }
  }

  const doDelete = async () => {
    if (!conversation) return
    setBusy(true)
    try {
      await deleteConversation(conversation.id)
      toast('删掉了。', 'success')
      setConfirm(null)
      setMenuOpen(false)
      navigate('/chat')
    } finally {
      setBusy(false)
    }
  }

  if (data === undefined) {
    return (
      <div className="chat-screen">
        <div className="chat-loading"><Spinner label="正在接通频道……" /></div>
      </div>
    )
  }
  if (data === null || !conversation) {
    return (
      <div className="chat-screen">
        <header className="chat-topbar">
          <div className="chat-topbar-left">
            <IconButton label="返回" onClick={() => navigate('/chat')}><ArrowLeft size={19} /></IconButton>
            <span className="chat-title">对话找不到了</span>
          </div>
        </header>
        <div className="chat-loading">
          <RadioMascot size={150} />
          <p>这段对话可能被删掉了。</p>
          <Button onClick={() => navigate('/chat')}>回到答疑列表</Button>
        </div>
      </div>
    )
  }

  const isGradePending = sending && mode === 'grade'
  const branch = conversation.branch
  const latestMode = MODE_META[mode]

  return (
    <div className="chat-screen">
      <header className="chat-topbar">
        <div className="chat-topbar-left">
          <IconButton label="返回答疑列表" onClick={() => navigate('/chat')}><ArrowLeft size={19} /></IconButton>
          <div className="chat-title-wrap">
            <h1 className="chat-title">{conversation.title || '新对话'}</h1>
            <div className="chat-title-meta mono">
              {conversation.archived ? '已归档 · ' : ''}{latestMode.name}
              {conversation.branch ? ' · 支线' : ''}
            </div>
          </div>
        </div>
        <div className="chat-topbar-actions">
          <IconButton label="整理成笔记" onClick={handleNote} disabled={noteBusy || messages.filter((m) => m.role === 'assistant').length === 0}>
            <NotebookPen size={18} />
          </IconButton>
          <IconButton label="对话操作" onClick={() => { setTitleDraft(conversation.title); setMenuOpen(true) }}>
            <MoreHorizontal size={19} />
          </IconButton>
        </div>
      </header>

      <div className="chat-mode-row">
        <Segmented<ChatMode>
          value={mode}
          onChange={changeMode}
          options={(['guide', 'direct', 'grade'] as const).map((m) => ({ value: m, label: MODE_META[m].name, title: MODE_META[m].description }))}
          size="sm"
          ariaLabel="答疑模式"
        />
        <span className="chat-mode-hint">{latestMode.description}</span>
      </div>

      <div className="chat-scroll" ref={scrollRef}>
        <div className="chat-messages" ref={messagesRef}>
          {branch && (
            <details className="branch-context" open={branch.selectedText.length < 360}>
              <summary>
                <GitBranch size={15} />
                <span>{branch.wholeMessage ? '从这条回复分出的支线' : '从圈选的这段话分出的支线'}</span>
                <span className="branch-source">《{branch.sourceConversationTitle}》</span>
              </summary>
              <blockquote>{branch.selectedText}</blockquote>
              <button
                type="button"
                className="text-link"
                onClick={() => navigate(`/chat/${branch.sourceConversationId}`)}
              >
                回去看原对话
              </button>
            </details>
          )}

          {messages.length === 0 && !sending && (
            <div className="chat-empty">
              <RadioMascot size={160} />
              <div className="eyebrow mono">{branch ? '支线已接上' : STATES.chat.empty.title}</div>
              <h2>{branch ? '围绕上面这段，问吧。' : STATES.chat.empty.text}</h2>
              <p className="chat-empty-mode">{latestMode.description}</p>
              {mode === 'grade' ? (
                <div className="chat-empty-actions">
                  <Button icon={<Camera size={16} />} onClick={() => setPhotoMenuOpen(true)}>拍作业 / 传图片</Button>
                  <Button variant="outline" onClick={() => { void changeMode('direct') }}>先问点别的</Button>
                </div>
              ) : (
                <div className="suggestion-list">
                  {SUGGESTIONS[mode === 'guide' ? 'guide' : 'direct'].map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="suggestion-chip"
                      onClick={() => {
                        setText(s)
                        window.setTimeout(() => textareaRef.current?.focus(), 60)
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {messages.map((message) => {
            if (message.role === 'user') {
              return (
                <div key={message.id} className="msg msg-user" data-message-id={message.id} data-message-role="user">
                  {message.attachments && message.attachments.length > 0 && <ChatImageGrid images={message.attachments} />}
                  {message.content && (
                    <div className="bubble">
                      <Markdown content={message.content} compact />
                    </div>
                  )}
                  <MessageFoot role="user" createdAt={message.createdAt} content={message.content} onCopy={() => void copy(message.content)} />
                </div>
              )
            }
            if (message.kind === 'error') {
              return (
                <div key={message.id} className="msg msg-assistant msg-error" data-message-id={message.id} data-message-role="assistant">
                  <div className="msg-assistant-head"><span className="assistant-mark"><Sparkles size={13} /></span><span>小灯</span></div>
                  <div className="error-box">
                    <strong>这次没接通。</strong>
                    <p>{message.error || message.content || '出了点问题。'}</p>
                  </div>
                  {message.toolEvents && message.toolEvents.length > 0 && (
                    <ToolEvents events={message.toolEvents} undoneIds={undoneIds} onUndo={handleUndo} />
                  )}
                </div>
              )
            }
            if (message.kind === 'grading' && message.grading) {
              return (
                <div key={message.id} className="msg msg-assistant msg-grading" data-message-id={message.id} data-message-role="assistant">
                  <div className="msg-assistant-head"><span className="assistant-mark"><Sparkles size={13} /></span><span>小灯 · 批改</span></div>
                  <GradingCard
                    grading={message.grading}
                    onAsk={() => window.setTimeout(() => textareaRef.current?.focus(), 40)}
                    onRephoto={() => {
                      if (mode !== 'grade') void setConversationMode(conversation.id, 'grade')
                      setPhotoMenuOpen(true)
                    }}
                  />
                  <MessageFoot role="assistant" createdAt={message.createdAt} content={message.content} onCopy={() => void copy(message.content)} onBranch={() => void branchWhole(message)} />
                </div>
              )
            }
            return (
              <div key={message.id} className="msg msg-assistant" data-message-id={message.id} data-message-role="assistant">
                <div className="msg-assistant-head">
                  <span className="assistant-mark"><Sparkles size={13} /></span>
                  <span>小灯</span>
                </div>
                <Markdown content={message.content} />
                {message.toolEvents && message.toolEvents.length > 0 && (
                  <ToolEvents events={message.toolEvents} undoneIds={undoneIds} onUndo={handleUndo} />
                )}
                <MessageFoot role="assistant" createdAt={message.createdAt} content={message.content} onCopy={() => void copy(message.content)} onBranch={() => void branchWhole(message)} />
              </div>
            )
          })}

          {sending && (
            <div className="msg msg-assistant msg-streaming">
              <div className="msg-assistant-head">
                <span className="assistant-mark"><Sparkles size={13} /></span>
                <span>小灯</span>
                <span className="streaming-dots" aria-hidden="true"><i /><i /><i /></span>
              </div>
              {isGradePending && !streamingText && (
                <div className="streaming-pending">
                  <span className="signal-bars" aria-hidden="true"><i /><i /><i /></span>
                  <span>{status || '小灯在批改作业……'}</span>
                </div>
              )}
              {streamingText && <Markdown content={streamingText} />}
              {liveTools.length > 0 && (
                <ToolEvents events={liveTools} undoneIds={undoneIds} onUndo={handleUndo} readOnly />
              )}
              {!isGradePending && !streamingText && (
                <div className="streaming-pending">
                  <span className="signal-bars" aria-hidden="true"><i /><i /><i /></span>
                  <span>{status || (thinking ? '小灯在想一想……' : '小灯在接收……')}</span>
                </div>
              )}
            </div>
          )}
          <div ref={bottomRef} className="chat-bottom-anchor" />
        </div>
      </div>

      {selection && !sending && (
        <div className="selection-bar">
          <div className="selection-copy">
            <span className="mono">已圈选</span>
            <p>“{selection.text.replace(/\s+/g, ' ').slice(0, 80)}{selection.text.length > 80 ? '…' : ''}”</p>
          </div>
          <div className="selection-actions">
            <button type="button" className="text-link" onClick={() => setSelection(null)}>取消</button>
            <Button size="sm" icon={<GitBranch size={14} />} onMouseDown={(e) => e.preventDefault()} onClick={() => void branchSelection()}>用这段开分支</Button>
          </div>
        </div>
      )}

      <div className="chat-composer-wrap">
        {attachments.length > 0 && (
          <div className="composer-attachments">
            {attachments.map((img) => (
              <div key={img.id} className="composer-thumb">
                <img src={img.dataUrl} alt={img.name || '待发送图片'} />
                <button type="button" onClick={() => setAttachments((list) => list.filter((a) => a.id !== img.id))} aria-label="移除图片"><X size={13} /></button>
              </div>
            ))}
            {compressing && <span className="composer-processing"><Spinner label="处理图片……" /></span>}
          </div>
        )}
        <div className="composer-box">
          <textarea
            ref={textareaRef}
            className="composer-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={(e) => void onPaste(e)}
            placeholder={mode === 'grade' ? '拍清楚题目和步骤。看不清的地方我会标出来。' : STATES.chat.placeholder}
            rows={1}
            maxLength={12000}
            aria-label="输入消息"
          />
          <div className="composer-tools">
            <div className="composer-tool-left">
              <IconButton label="加图片" onClick={() => setPhotoMenuOpen(true)} disabled={sending}><ImageIcon size={19} /></IconButton>
              <IconButton label="插入代码块" onClick={() => insertSnippet('\n```\n', '\n```\n', '')} disabled={sending}><Code2 size={18} /></IconButton>
              <IconButton label="插入公式" onClick={() => insertSnippet('$', '$', 'x')} disabled={sending}><Sigma size={18} /></IconButton>
            </div>
            <div className="composer-tool-right">
              {sending ? (
                <Button variant="outline" size="sm" icon={<Square size={13} />} onClick={() => void send()}>停止</Button>
              ) : (
                <Button
                  size="sm"
                  icon={<SendHorizontal size={15} />}
                  onClick={() => void send()}
                  disabled={(!text.trim() && attachments.length === 0) || compressing}
                >
                  发送
                </Button>
              )}
            </div>
          </div>
        </div>
        <div className="composer-hint mono">Enter 发送（电脑）· Shift+Enter 换行 · 选中回复可开分支</div>
      </div>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="visually-hidden" onChange={(e) => void onFileChange(e)} />
      <input ref={galleryRef} type="file" accept="image/*" multiple className="visually-hidden" onChange={(e) => void onFileChange(e)} />

      <Modal open={photoMenuOpen} onClose={() => setPhotoMenuOpen(false)} title="加一张图片" size="sm">
        <div className="photo-menu">
          <button type="button" className="photo-option" onClick={() => { cameraRef.current?.click(); setPhotoMenuOpen(false) }}>
            <Camera size={22} />
            <span><strong>拍照</strong><em>拍作业、题目、课本都行</em></span>
          </button>
          <button type="button" className="photo-option" onClick={() => { galleryRef.current?.click(); setPhotoMenuOpen(false) }}>
            <ImageIcon size={22} />
            <span><strong>从相册选</strong><em>一次最多 4 张</em></span>
          </button>
          <p className="muted small">图片会先在这台设备上压小一点，再发给 AI。看不清的地方它会标出来，不会硬猜。</p>
        </div>
      </Modal>

      <Modal
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        eyebrow="对话"
        title={conversation.title}
        size="sm"
        footer={(
          <>
            <Button variant="ghost" icon={conversation.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />} onClick={() => setConfirm('archive')}>
              {conversation.archived ? '取消归档' : '归档'}
            </Button>
            <span className="grow" />
            <Button variant="ghost" icon={<X size={15} />} onClick={() => setConfirm('delete')}>删除</Button>
          </>
        )}
      >
        <div className="form-stack">
          <label className="field">
            <span className="field-label">标题</span>
            <div className="inline-field">
              <input className="input" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} maxLength={60} />
              <Button variant="outline" onClick={saveTitle} disabled={!titleDraft.trim()}>保存</Button>
            </div>
          </label>
          <p className="muted small">归档只是收起来；删除会连对话和图片一起删掉，找不回来。</p>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirm === 'archive'}
        title={conversation.archived ? '取消归档？' : STATES.confirm.archive.title}
        text={conversation.archived ? '它会回到“进行中”列表。' : STATES.confirm.archive.text}
        confirmLabel={conversation.archived ? '取消归档' : STATES.confirm.archive.confirm}
        cancelLabel={STATES.confirm.archive.cancel}
        loading={busy}
        onConfirm={() => void doArchive()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        title={STATES.confirm.delete.title}
        text={STATES.confirm.delete.text}
        confirmLabel={STATES.confirm.delete.confirm}
        cancelLabel={STATES.confirm.delete.cancel}
        danger
        loading={busy}
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  )
}
