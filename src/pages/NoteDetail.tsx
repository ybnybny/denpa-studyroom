import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Check, Copy, Trash2 } from 'lucide-react'
import { db } from '../lib/db'
import { deleteNote } from '../lib/actions'
import { copyToClipboard } from '../lib/media'
import { formatCN, todayStr } from '../lib/dates'
import { toast } from '../lib/bus'
import { useApp } from '../app/AppContext'
import { Markdown } from '../components/Markdown'
import { Button, ConfirmDialog, IconButton, Spinner } from '../components/ui'

export function NoteDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { pushToast } = useApp()
  const note = useLiveQuery(() => (id ? db.notes.get(id) : undefined), [id])
  const [copied, setCopied] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  if (note === undefined) {
    return <div className="note-screen"><div className="page-loading"><Spinner label="加载中……" /></div></div>
  }
  if (!note) {
    return (
      <div className="note-screen">
        <header className="note-topbar">
          <IconButton label="回到笔记" onClick={() => navigate('/notes')}><ArrowLeft size={19} /></IconButton>
          <span className="note-top-title">笔记找不到了</span>
        </header>
        <div className="page-loading">
          <p>这篇笔记不存在或已被删除。</p>
          <Button onClick={() => navigate('/notes')}>回到笔记列表</Button>
        </div>
      </div>
    )
  }

  const copy = async () => {
    const ok = await copyToClipboard(note.content)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
      toast('已复制。', 'success')
    } else {
      pushToast({ text: '复制失败。', kind: 'warn' })
    }
  }

  const remove = async () => {
    setDeleting(true)
    try {
      await deleteNote(note.id)
      toast('已删除。', 'success')
      navigate('/notes')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="note-screen">
      <header className="note-topbar">
        <div className="note-top-left">
          <IconButton label="回到笔记" onClick={() => navigate('/notes')}><ArrowLeft size={19} /></IconButton>
          <span className="note-top-title">笔记</span>
        </div>
        <div className="note-top-actions">
          <IconButton label="复制全文" onClick={() => void copy()}>{copied ? <Check size={18} /> : <Copy size={18} />}</IconButton>
          <IconButton label="删掉这篇笔记" onClick={() => setConfirmDelete(true)}><Trash2 size={18} /></IconButton>
        </div>
      </header>

      <article className="note-read">
        <div className="note-read-head">
          <div className="eyebrow mono">{note.subject || '学习'} · {formatCN(todayStr(new Date(note.updatedAt)), false)}</div>
          <h1>{note.title}</h1>
          <div className="note-read-meta">
            <span>{note.auto ? '自动整理' : '整理自对话'}</span>
            {note.tags.map((t) => <span key={t} className="tag">{t}</span>)}
          </div>
        </div>
        <div className="note-body">
          <Markdown content={note.content} className="markdown-note" />
        </div>
        <div className="note-read-foot">
          <div>
            <div className="empty-actions">
              {note.sourceConversationId && (
                <Button variant="outline" size="sm" onClick={() => navigate(`/chat/${note.sourceConversationId}`)}>看原对话</Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => navigate('/notes')}>回到笔记列表</Button>
            </div>
          </div>
        </div>
      </article>

      <ConfirmDialog
        open={confirmDelete}
        title="删除这篇笔记？"
        text="删除后无法恢复。原对话会保留。"
        confirmLabel="删除"
        danger
        loading={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}
