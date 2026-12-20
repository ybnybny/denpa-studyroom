import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Archive,
  ArchiveRestore,
  GitBranch,
  MoreHorizontal,
  Plus,
  Trash2,
} from 'lucide-react'
import clsx from 'clsx'
import { db } from '../lib/db'
import { useApp } from '../app/AppContext'
import {
  archiveConversation,
  createConversation,
  deleteAllArchivedConversations,
  deleteConversation,
  unarchiveConversation,
} from '../lib/chat'
import { formatTimestamp } from '../lib/dates'
import { toast } from '../lib/bus'
import { MODE_META, STATES } from '../data/content'
import { Button, ConfirmDialog, EmptyState, IconButton, Modal, PageHeader, Segmented } from '../components/ui'
import { RadioMascot } from '../components/Mascot'
import type { Conversation } from '../lib/types'

type Tab = 'active' | 'archived'

export function ChatList() {
  const navigate = useNavigate()
  const { settings } = useApp()
  const [tab, setTab] = useState<Tab>('active')
  const [menuConv, setMenuConv] = useState<Conversation | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'archive' | 'delete'; conversation: Conversation } | null>(null)
  const [busy, setBusy] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [creating, setCreating] = useState(false)

  const conversations = useLiveQuery(() => db.conversations.orderBy('updatedAt').reverse().toArray(), [])
  const active = useMemo(() => (conversations || []).filter((c) => !c.archived), [conversations])
  const archived = useMemo(() => (conversations || []).filter((c) => c.archived), [conversations])
  const list = tab === 'active' ? active : archived

  const newChat = async () => {
    if (creating) return
    setCreating(true)
    try {
      const convo = await createConversation({ mode: settings.defaultChatMode || 'guide' })
      navigate(`/chat/${convo.id}`)
    } finally {
      setCreating(false)
    }
  }

  const runArchive = async (conversation: Conversation) => {
    setBusy(true)
    try {
      if (conversation.archived) {
        await unarchiveConversation(conversation.id)
        toast('回到列表了。', 'success')
      } else {
        await archiveConversation(conversation.id)
        toast('归档了。想找的时候能在“已归档”里翻到。', 'success')
      }
      setConfirm(null)
      setMenuConv(null)
    } finally {
      setBusy(false)
    }
  }

  const runDelete = async (conversation: Conversation) => {
    setBusy(true)
    try {
      await deleteConversation(conversation.id)
      toast('删掉了。', 'success')
      setConfirm(null)
      setMenuConv(null)
      if (menuConv?.id === conversation.id) navigate('/chat', { replace: true })
    } finally {
      setBusy(false)
    }
  }

  const clearArchived = async () => {
    setBusy(true)
    try {
      const count = await deleteAllArchivedConversations()
      toast(`删掉了 ${count} 段归档对话。`, 'success')
      setClearOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="chat-list-page page-enter">
      <PageHeader
        eyebrow="TUTOR + PARTNER"
        title="答疑"
        sub="卡住的地方直接丢过来。可以带着想，也可以直接要答案。"
        action={<Button icon={<Plus size={16} />} onClick={newChat} loading={creating}>新对话</Button>}
      />
      <div className="chat-list-toolbar">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          ariaLabel="对话筛选"
          options={[
            { value: 'active', label: `进行中${active.length ? ` ${active.length}` : ''}` },
            { value: 'archived', label: `已归档${archived.length ? ` ${archived.length}` : ''}` },
          ]}
        />
        {tab === 'archived' && archived.length > 0 && (
          <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => setClearOpen(true)}>清空已归档</Button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="empty-card card">
          <EmptyState
            illustration={<RadioMascot size={145} />}
            title={tab === 'active' ? STATES.chatList.empty.title : STATES.archivedChat.empty.title}
            text={tab === 'active' ? STATES.chatList.empty.text : STATES.archivedChat.empty.text}
            action={tab === 'active'
              ? <Button icon={<Plus size={15} />} onClick={newChat} loading={creating}>{STATES.chatList.empty.action}</Button>
              : undefined}
          />
        </div>
      ) : (
        <div className="conversation-list">
          {list.map((conv) => (
            <article key={conv.id} className={clsx('conversation-card', conv.archived && 'is-archived')}>
              <button type="button" className="conversation-main" onClick={() => navigate(`/chat/${conv.id}`)}>
                <div className="conversation-top">
                  <h3>{conv.title || '新对话'}</h3>
                  <span className="conversation-time mono">{formatTimestamp(conv.updatedAt)}</span>
                </div>
                <p className="conversation-preview">{conv.lastMessage || '还没有消息。点进去开始。'}</p>
                <div className="conversation-tags">
                  <span className="tag">{MODE_META[conv.mode].name}</span>
                  {conv.branch && <span className="tag tag-branch"><GitBranch size={11} /> 支线</span>}
                  {conv.noteCount > 0 && <span className="tag">笔记 ×{conv.noteCount}</span>}
                  {conv.archived && <span className="tag">已归档</span>}
                </div>
              </button>
              <IconButton label="对话操作" className="conversation-more" onClick={() => setMenuConv(conv)}>
                <MoreHorizontal size={18} />
              </IconButton>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={!!menuConv}
        onClose={() => setMenuConv(null)}
        eyebrow="对话"
        title={menuConv?.title || '对话操作'}
        size="sm"
      >
        {menuConv && (
          <div className="action-menu">
            <Button
              variant="outline"
              icon={menuConv.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
              onClick={() => setConfirm({ kind: 'archive', conversation: menuConv })}
            >
              {menuConv.archived ? '取消归档' : '归档这段对话'}
            </Button>
            <Button variant="ghost" icon={<Trash2 size={16} />} onClick={() => setConfirm({ kind: 'delete', conversation: menuConv })}>
              删除这段对话
            </Button>
            <p className="muted small">归档只是收起来，内容还在。删除就找不回来了。</p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === 'archive'
          ? (confirm.conversation.archived ? '取消归档？' : STATES.confirm.archive.title)
          : STATES.confirm.delete.title}
        text={confirm?.kind === 'archive'
          ? (confirm.conversation.archived ? '它会回到“进行中”列表。' : STATES.confirm.archive.text)
          : STATES.confirm.delete.text}
        confirmLabel={confirm?.kind === 'archive'
          ? (confirm.conversation.archived ? '取消归档' : STATES.confirm.archive.confirm)
          : STATES.confirm.delete.confirm}
        cancelLabel={confirm?.kind === 'archive' ? STATES.confirm.archive.cancel : STATES.confirm.delete.cancel}
        danger={confirm?.kind === 'delete'}
        loading={busy}
        onConfirm={() => {
          if (!confirm) return
          if (confirm.kind === 'archive') void runArchive(confirm.conversation)
          else void runDelete(confirm.conversation)
        }}
        onCancel={() => setConfirm(null)}
      />

      <ConfirmDialog
        open={clearOpen}
        title="清空全部已归档对话？"
        text={`${archived.length} 段已归档对话会被删掉，找不回来。`}
        confirmLabel="全部删掉"
        danger
        loading={busy}
        onConfirm={clearArchived}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  )
}
