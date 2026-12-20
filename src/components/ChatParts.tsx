import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BookOpen,
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  HelpCircle,
  Image as ImageIcon,
  ListChecks,
  NotebookPen,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  Undo2,
  XCircle,
} from 'lucide-react'
import { Markdown } from './Markdown'
import { Button, Modal } from './ui'
import { toolDisplayName } from '../lib/tools'
import { formatTimestamp } from '../lib/dates'
import type { GradingProblem, GradingResult, ImageAttachment, ToolEvent } from '../lib/types'

export function ChatImageGrid({ images }: { images: ImageAttachment[] }) {
  const [open, setOpen] = useState<ImageAttachment | null>(null)
  if (!images.length) return null
  return (
    <>
      <div className={`chat-images ${images.length === 1 ? 'is-single' : ''}`}>
        {images.map((img) => (
          <button key={img.id} type="button" className="chat-image-btn" onClick={() => setOpen(img)} aria-label="查看图片">
            <img src={img.dataUrl} alt={img.name || '上传的图片'} loading="lazy" />
          </button>
        ))}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} size="lg" title="图片">
        {open && <img className="lightbox-img" src={open.dataUrl} alt={open.name || '上传的图片'} />}
      </Modal>
    </>
  )
}

function verdictMeta(verdict: GradingProblem['verdict']) {
  switch (verdict) {
    case 'correct': return { label: '对', icon: CheckCircle2, cls: 'v-correct' }
    case 'partial': return { label: '部分对', icon: CircleDashed, cls: 'v-partial' }
    case 'wrong': return { label: '错', icon: XCircle, cls: 'v-wrong' }
    default: return { label: '看不清', icon: HelpCircle, cls: 'v-unclear' }
  }
}

export function GradingCard({
  grading,
  onAsk,
  onRephoto,
}: {
  grading: GradingResult
  onAsk: () => void
  onRephoto: () => void
}) {
  const navigate = useNavigate()
  const counts = {
    correct: grading.problems.filter((p) => p.verdict === 'correct').length,
    partial: grading.problems.filter((p) => p.verdict === 'partial').length,
    wrong: grading.problems.filter((p) => p.verdict === 'wrong').length,
    unclear: grading.problems.filter((p) => p.verdict === 'unclear').length,
  }
  return (
    <div className="grading-card">
      <div className="grading-head">
        <div>
          <div className="eyebrow mono">作业批改 · {grading.subject}</div>
          <h3>{grading.title}</h3>
          <div className="grading-overall"><Markdown content={grading.overall} compact /></div>
        </div>
        {grading.score && (
          <div className="grading-score">
            <span className="grading-score-num mono">{grading.score.earned}</span>
            <span className="grading-score-total mono">/ {grading.score.total}</span>
          </div>
        )}
      </div>
      <div className="grading-counts">
        {counts.correct > 0 && <span className="gc gc-correct"><CheckCircle2 size={13} /> 对 {counts.correct}</span>}
        {counts.partial > 0 && <span className="gc gc-partial"><CircleDashed size={13} /> 半对 {counts.partial}</span>}
        {counts.wrong > 0 && <span className="gc gc-wrong"><XCircle size={13} /> 错 {counts.wrong}</span>}
        {counts.unclear > 0 && <span className="gc gc-unclear"><HelpCircle size={13} /> 看不清 {counts.unclear}</span>}
        {grading.confidence === 'low' && <span className="gc">图片有点糊，结论仅供参考</span>}
      </div>
      <div className="grading-problems">
        {grading.problems.map((p, i) => {
          const meta = verdictMeta(p.verdict)
          const Icon = meta.icon
          return (
            <div key={`${p.label}-${i}`} className={`grading-problem ${meta.cls}`}>
              <div className="grading-problem-head">
                <span className="grading-verdict"><Icon size={16} /> {meta.label}</span>
                <strong>{p.label}</strong>
              </div>
              {p.yourAnswer && (
                <div className="grading-field">
                  <span className="grading-label mono">你的答案</span>
                  <Markdown content={p.yourAnswer} compact />
                </div>
              )}
              {p.correctAnswer && (
                <div className="grading-field">
                  <span className="grading-label mono">正确答案</span>
                  <Markdown content={p.correctAnswer} compact />
                </div>
              )}
              {p.issue && (
                <div className="grading-field">
                  <span className="grading-label mono">问题</span>
                  <Markdown content={p.issue} compact />
                </div>
              )}
              {p.fix && (
                <div className="grading-field">
                  <span className="grading-label mono">怎么改</span>
                  <Markdown content={p.fix} compact />
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="grading-summary">
        <Markdown content={grading.summary} compact />
      </div>
      {grading.weakPoints.length > 0 && (
        <div className="grading-weak">
          <div className="grading-label mono">这次暴露的薄弱点</div>
          <div className="grading-weak-list">
            {grading.weakPoints.map((w) => (
              <div key={w.topic} className="weak-point">
                <strong>{w.topic}</strong>
                <Markdown content={w.explanation} compact />
              </div>
            ))}
          </div>
        </div>
      )}
      {grading.next.length > 0 && (
        <div className="grading-next">
          <div className="grading-label mono">接下来</div>
          <ol>
            {grading.next.map((n, i) => <li key={i}><Markdown content={n} compact /></li>)}
          </ol>
        </div>
      )}
      <div className="grading-foot">
        {grading.reviewAdded ? (
          <Button variant="outline" size="sm" icon={<ListChecks size={14} />} onClick={() => navigate('/review')}>
            {grading.reviewAdded} 道错题已进复习
          </Button>
        ) : (
          <span className="muted small">这次没有自动加复习题。</span>
        )}
        <Button variant="ghost" size="sm" icon={<ImageIcon size={14} />} onClick={onRephoto}>再拍一份</Button>
        <Button variant="ghost" size="sm" icon={<Sparkles size={14} />} onClick={onAsk}>接着问</Button>
      </div>
    </div>
  )
}

function toolIcon(name: string) {
  switch (name) {
    case 'manage_schedule': return <BookOpen size={15} />
    case 'manage_tasks': return <ListChecks size={15} />
    case 'remember': return <Sparkles size={15} />
    case 'add_review_items': return <RotateCcw size={15} />
    case 'save_note': return <NotebookPen size={15} />
    case 'search_web': return <Search size={15} />
    case 'create_learning_plan': return <BookOpen size={15} />
    case 'create_exercise_set': return <Target size={15} />
    default: return <Sparkles size={15} />
  }
}

export function ToolEvents({ events, undoneIds, onUndo, readOnly = false }: { events: ToolEvent[]; undoneIds: Set<string>; onUndo: (event: ToolEvent) => void; readOnly?: boolean }) {
  const navigate = useNavigate()
  if (!events.length) return null
  return (
    <div className="tool-events">
      {events.map((event) => {
        const result = (event.result || {}) as Record<string, unknown>
        const searchResults = Array.isArray(result.results)
          ? (result.results as Array<{ title?: string; url?: string; snippet?: string }>)
          : []
        const link = event.name === 'create_learning_plan' && typeof result.planId === 'string'
          ? { to: '/plan', label: '打开规划' }
          : event.name === 'create_exercise_set' && typeof result.setId === 'string'
            ? { to: `/exercises/${result.setId}`, label: '打开习题' }
            : event.name === 'save_note' && typeof result.noteId === 'string'
              ? { to: `/notes/${result.noteId}`, label: '看笔记' }
              : event.name === 'add_review_items'
                ? { to: '/review', label: '去复习' }
                : null
        const undone = undoneIds.has(event.id)
        return (
          <div key={event.id} className={`tool-event ${event.status === 'error' ? 'is-error' : ''}`}>
            <div className="tool-event-head">
              <span className="tool-event-icon">{toolIcon(event.name)}</span>
              <span className="tool-event-name">{toolDisplayName(event.name)}</span>
              <span className="tool-event-status mono">{event.status === 'error' ? '没做成' : event.status === 'running' ? '处理中' : '已完成'}</span>
            </div>
            <p className="tool-event-summary">{event.error || event.summary || (event.status === 'error' ? '这一步没成功。' : '改好了。')}</p>
            {event.name === 'search_web' && searchResults.length > 0 && (
              <div className="tool-search-results">
                {searchResults.slice(0, 6).map((r, i) => (
                  <a key={i} href={r.url} target="_blank" rel="noreferrer noopener">
                    <span>{r.title || r.url}</span>
                    <ExternalLink size={12} />
                  </a>
                ))}
              </div>
            )}
            {!readOnly && (
              <div className="tool-event-foot">
                {link && <Button variant="outline" size="sm" onClick={() => navigate(link.to)}>{link.label}</Button>}
                {event.undo && (
                <Button variant="ghost" size="sm" icon={<Undo2 size={13} />} onClick={() => onUndo(event)} disabled={undone}>
                  {undone ? '已撤销' : '撤销这一步'}
                </Button>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function MessageFoot({
  role,
  createdAt,
  content,
  onCopy,
  onBranch,
}: {
  role: 'user' | 'assistant'
  createdAt: number
  content: string
  onCopy: () => void
  onBranch?: () => void
}) {
  return (
    <div className={`msg-foot ${role === 'user' ? 'is-user' : ''}`}>
      <span className="mono msg-time">{formatTimestamp(createdAt)}</span>
      <button type="button" className="msg-action" onClick={onCopy}>复制</button>
      {onBranch && <button type="button" className="msg-action" onClick={onBranch}>分支</button>}
    </div>
  )
}
