import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, NotebookPen, Search } from 'lucide-react'
import { db } from '../lib/db'
import { formatTimestamp } from '../lib/dates'
import { stripMarkdown } from '../lib/markdown'
import { STATES } from '../data/content'
import { Button, Card, EmptyState, PageHeader, Tag } from '../components/ui'
import { MushroomMascot } from '../components/Mascot'

export function Notes() {
  const navigate = useNavigate()
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), [])
  const [query, setQuery] = useState('')
  const list = useMemo(() => {
    const rows = notes || []
    const q = query.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q) || n.tags.some((t) => t.toLowerCase().includes(q)))
  }, [notes, query])

  return (
    <div className="notes-page page-enter">
      <PageHeader
        eyebrow="NOTEBOOK"
        title="答疑笔记"
        sub="不是聊天记录。是把讲清楚的东西，写成以后还能看懂的样子。"
        action={<Button variant="outline" icon={<NotebookPen size={15} />} onClick={() => navigate('/chat')}>去答疑</Button>}
      />

      <div className="notes-toolbar">
        <div className="search-box">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜标题、正文或标签……"
            aria-label="搜索笔记"
          />
        </div>
        <span className="muted small">在答疑里点右上角的笔记按钮，或者聊够 3 轮会自动整理。</span>
      </div>

      {notes === undefined ? null : list.length === 0 ? (
        <Card className="empty-card">
          <EmptyState
            illustration={<MushroomMascot size={125} />}
            title={notes.length === 0 ? STATES.notes.empty.title : '没搜到'}
            text={notes.length === 0 ? STATES.notes.empty.text : '换一个词试试，或者把搜索框清空。'}
            action={notes.length === 0 ? <Button onClick={() => navigate('/chat')}>去问小灯</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="notes-grid">
          {list.map((note) => (
            <article key={note.id} className="note-card">
              <button type="button" className="note-card-main" onClick={() => navigate(`/notes/${note.id}`)}>
                <div className="note-card-meta">
                  <span className="mono">{formatTimestamp(note.updatedAt)}</span>
                  {note.subject && <Tag>{note.subject}</Tag>}
                  <Tag>{note.auto ? '自动整理' : '手动整理'}</Tag>
                </div>
                <h2>{note.title}</h2>
                <p>{stripMarkdown(note.content, 150)}</p>
                <div className="note-card-foot">
                  <div className="note-tags">
                    {note.tags.slice(0, 3).map((t) => <span key={t} className="tag">{t}</span>)}
                    {note.sourceConversationTitle && <span className="note-source">来自《{note.sourceConversationTitle}》</span>}
                  </div>
                  <ArrowRight size={16} />
                </div>
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
