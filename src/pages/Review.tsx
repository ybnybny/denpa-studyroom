import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  Eye,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import { generateReviewItems } from '../lib/notes'
import { deleteReviewItem, dueLabel, gradeReview, reviewSourceLabel } from '../lib/review'
import { toast } from '../lib/bus'
import { STATES } from '../data/content'
import { Markdown } from '../components/Markdown'
import { RadioMascot } from '../components/Mascot'
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Modal,
  PageHeader,
  Spinner,
  Tag,
} from '../components/ui'
import type { ReviewGrade, ReviewItem } from '../lib/types'

type Session = { queue: ReviewItem[]; index: number; revealed: boolean; userAnswer: string; counts: { again: number; hard: number; good: number } }

export function ReviewPage() {
  const { settings, pushToast } = useApp()
  const items = useLiveQuery(() => db.reviewItems.where('status').equals('active').toArray(), [])
  const checkins = useLiveQuery(async () => {
    const rows = await db.checkins.orderBy('createdAt').reverse().limit(12).toArray()
    const tasks = await db.tasks.toArray()
    const map = new Map(tasks.map((t) => [t.id, t.title]))
    return rows.filter((c) => c.status !== 'done').map((c) => ({ ...c, title: map.get(c.taskId) || '任务' }))
  }, [])
  const [session, setSession] = useState<Session | null>(null)
  const [finished, setFinished] = useState<{ again: number; hard: number; good: number } | null>(null)
  const [genOpen, setGenOpen] = useState(false)
  const [genCount, setGenCount] = useState(5)
  const [genTopic, setGenTopic] = useState('')
  const [generating, setGenerating] = useState(false)
  const [genError, setGenError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ReviewItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [showAllCards, setShowAllCards] = useState(false)

  const now = Date.now()
  const due = useMemo(() => (items || []).filter((i) => i.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt), [items, now])
  const all = useMemo(() => (items || []).slice().sort((a, b) => a.dueAt - b.dueAt), [items])
  const visibleCards = showAllCards ? all : all.slice(0, 6)
  const weakTags = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of items || []) {
      for (const tag of item.tags || []) map.set(tag, (map.get(tag) || 0) + 1 + (item.lapses || 0) * 2)
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  }, [items])

  const startSession = (queue?: ReviewItem[]) => {
    const list = queue || due
    if (list.length === 0) {
      pushToast({ text: '现在没有到期的卡。可以先生成几张，或者去学点新的。', kind: 'info' })
      return
    }
    setFinished(null)
    setSession({ queue: list, index: 0, revealed: false, userAnswer: '', counts: { again: 0, hard: 0, good: 0 } })
  }

  const current = session ? session.queue[session.index] : null

  const reveal = () => {
    if (!session) return
    setSession({ ...session, revealed: true })
  }

  const grade = async (g: ReviewGrade) => {
    if (!session || !current) return
    try {
      await gradeReview(current.id, g)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '没记上。', kind: 'error' })
      return
    }
    const counts = { ...session.counts, [g]: session.counts[g] + 1 }
    const nextIndex = session.index + 1
    if (nextIndex >= session.queue.length) {
      setFinished(counts)
      setSession(null)
    } else {
      setSession({ ...session, index: nextIndex, revealed: false, userAnswer: '', counts })
    }
  }

  const openGen = () => {
    setGenCount(5)
    setGenTopic('')
    setGenError('')
    setGenOpen(true)
  }

  const generate = async () => {
    if (generating) return
    setGenerating(true)
    setGenError('')
    try {
      const created = await generateReviewItems({
        count: genCount,
        topic: genTopic.trim() || undefined,
        settings,
      })
      toast(`出了 ${created.length} 张新卡，已经在“今天到期”里。`, 'success')
      setGenOpen(false)
      startSession(created)
    } catch (err) {
      setGenError(err instanceof Error ? err.message : '这次没出成题。')
    } finally {
      setGenerating(false)
    }
  }

  const removeItem = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteReviewItem(deleteTarget.id)
      toast('删掉了。', 'success')
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="review-page page-enter">
      <PageHeader
        eyebrow="ACTIVE RECALL"
        title="复习"
        sub="忘掉很正常。把该记的捡回来，比一直学新的划算。"
        action={<Button icon={<Sparkles size={15} />} onClick={openGen}>生成复习题</Button>}
      />

      <div className="review-stats">
        <Card className="review-stat-card">
          <div className="review-stat-main">
            <span className="review-stat-num mono">{due.length}</span>
            <span>张到期</span>
          </div>
          <p>共 {all.length} 张卡{weakTags.length ? ` · 最常错的：${weakTags.slice(0, 3).map(([t]) => t).join('、')}` : ''}</p>
        </Card>
        <Card className="review-stat-card">
          <div className="review-stat-main">
            <span className="review-stat-num mono">{all.reduce((n, i) => n + (i.reps || 0), 0)}</span>
            <span>次回忆</span>
          </div>
          <p>每次回忆都会把下次到期时间往后推。</p>
        </Card>
        <Card className="review-stat-card is-accent">
          <div className="review-stat-main">
            <span className="review-stat-num mono">{all.reduce((n, i) => n + (i.lapses || 0), 0)}</span>
            <span>次忘记</span>
          </div>
          <p>忘了不代表白学。它只是需要再见一次。</p>
        </Card>
      </div>

      {finished && (
        <Card className="review-finished">
          <div className="review-finished-art"><RadioMascot size={130} /></div>
          <div>
            <div className="eyebrow mono">SESSION CLEAR</div>
            <h2>这一轮看完了。</h2>
            <p>记得 {finished.good} 张，有点模糊 {finished.hard} 张，忘了 {finished.again} 张。忘掉的那几张，十分钟后会再出现。</p>
            <div className="empty-actions">
              <Button onClick={() => startSession()}>再来一轮</Button>
              <Button variant="outline" icon={<Sparkles size={14} />} onClick={openGen}>再出几道</Button>
            </div>
          </div>
        </Card>
      )}

      {session && current ? (
        <Card className="review-session">
          <div className="review-session-head">
            <span className="mono">{session.index + 1} / {session.queue.length}</span>
            <div className="review-session-tags">
              {current.subject && <Tag>{current.subject}</Tag>}
              {current.tags.slice(0, 3).map((t) => <Tag key={t}>{t}</Tag>)}
            </div>
            <span className="mono muted">来自：{reviewSourceLabel(current.source)}</span>
          </div>
          <div className="review-question">
            <div className="eyebrow mono">QUESTION</div>
            <Markdown content={current.question} />
          </div>
          {!session.revealed ? (
            <>
              <div className="review-answer-box">
                <label className="field-label" htmlFor="review-self-answer">先自己写 / 算一遍（可不写，但写出来更记得住）</label>
                <textarea
                  id="review-self-answer"
                  className="textarea"
                  rows={3}
                  value={session.userAnswer}
                  onChange={(e) => setSession({ ...session, userAnswer: e.target.value })}
                  placeholder="在这里写你的答案或关键步骤……"
                />
              </div>
              <div className="review-session-actions">
                <Button variant="ghost" onClick={() => setSession(null)}>先退出</Button>
                <Button icon={<Eye size={15} />} onClick={reveal}>看答案</Button>
              </div>
            </>
          ) : (
            <>
              {session.userAnswer.trim() && (
                <div className="review-mine">
                  <div className="eyebrow mono">你刚写的</div>
                  <p>{session.userAnswer}</p>
                </div>
              )}
              <div className="review-answer">
                <div className="eyebrow mono">ANSWER</div>
                <Markdown content={current.answer} />
                {current.explanation && (
                  <details className="review-explain">
                    <summary>看解析</summary>
                    <Markdown content={current.explanation} compact />
                  </details>
                )}
              </div>
              <div className="review-grade-row">
                <button type="button" className="grade-btn grade-again" onClick={() => void grade('again')}>
                  <X size={18} /><strong>忘了</strong><em>10 分钟后再来</em>
                </button>
                <button type="button" className="grade-btn grade-hard" onClick={() => void grade('hard')}>
                  <RotateCcw size={18} /><strong>有点模糊</strong><em>明天再看一次</em>
                </button>
                <button type="button" className="grade-btn grade-good" onClick={() => void grade('good')}>
                  <Check size={18} /><strong>记得</strong><em>往后推几天</em>
                </button>
              </div>
              <div className="review-session-actions">
                <Button variant="ghost" onClick={() => setSession(null)}>先退出</Button>
              </div>
            </>
          )}
        </Card>
      ) : !finished ? (
        due.length > 0 ? (
          <Card className="review-start-card">
            <div>
              <div className="eyebrow mono">DUE NOW</div>
              <h2>有 {due.length} 张卡到期了。</h2>
              <p>一次看一张。先自己想，再看答案。想不起来就老实点“忘了”，它会再回来。</p>
            </div>
            <Button size="lg" onClick={() => startSession()} icon={<ArrowRight size={16} />}>开始复习</Button>
          </Card>
        ) : (
          <Card className="empty-card">
            <EmptyState
              illustration={<RadioMascot size={130} />}
              title={STATES.review.empty.title}
              text={all.length > 0 ? STATES.review.empty.text : '卡片还是空的。做完作业批改、打卡时勾“只做了一半”，或者让小灯按薄弱点出几张。'}
              action={(
                <div className="empty-actions">
                  <Button icon={<Sparkles size={15} />} onClick={openGen}>让小灯出几张</Button>
                  {all.length > 0 && <Button variant="outline" onClick={() => startSession()}>提前复习全部</Button>}
                </div>
              )}
            />
          </Card>
        )
      ) : null}

      {all.length > 0 && (
        <section className="review-all">
          <div className="section-head">
            <div>
              <div className="eyebrow mono">ALL CARDS</div>
              <h2 className="section-title">全部卡片</h2>
              <p className="section-sub">到期时间会随着你的回忆往后推。不想要的卡可以删掉。</p>
            </div>
          </div>
          <div className="review-list">
            {visibleCards.map((item) => (
              <article key={item.id} className={clsx('review-row', item.dueAt <= now && 'is-due')}>
                <button
                  type="button"
                  className="review-row-main"
                  onClick={() => startSession([item])}
                >
                  <span className={clsx('review-row-dot', item.dueAt <= now && 'is-due')} aria-hidden="true" />
                  <span className="review-row-text">
                    <strong>{item.question.replace(/[#*`$]/g, '').replace(/\s+/g, ' ').slice(0, 90)}</strong>
                    <span className="review-row-tags">
                      {item.subject && <Tag>{item.subject}</Tag>}
                      {item.tags.slice(0, 2).map((t) => <Tag key={t}>{t}</Tag>)}
                      <span className="mono muted">{reviewSourceLabel(item.source)} · 复习 {item.reps} 次 · 忘 {item.lapses} 次</span>
                    </span>
                  </span>
                  <span className="review-row-due mono"><Clock size={12} /> {dueLabel(item.dueAt)}</span>
                  <ChevronRight size={16} className="muted" />
                </button>
                <button type="button" className="review-row-delete" aria-label="删除这张卡" onClick={() => setDeleteTarget(item)}>
                  <Trash2 size={15} />
                </button>
              </article>
            ))}
          </div>
          {all.length > 6 && (
            <div className="review-expand">
              <Button variant="ghost" size="sm" onClick={() => setShowAllCards((v) => !v)}>
                {showAllCards ? '收起，只看前 6 张' : `展开全部 ${all.length} 张`}
              </Button>
            </div>
          )}
        </section>
      )}

      {checkins && checkins.length > 0 && (
        <Card className="review-weak-card">
          <div className="eyebrow mono">WEAK SIGNALS</div>
          <h3>最近卡住的地方</h3>
          <p className="muted small">生成复习题时，小灯会优先照顾这些。</p>
          <div className="weak-chips">
            {checkins.slice(0, 6).map((c) => (
              <span key={c.id} className="weak-chip">
                <strong>{c.title}</strong>
                <em>{c.status === 'partial' ? '只做了一半' : '没做'}{c.note ? ` · ${c.note}` : ''}</em>
              </span>
            ))}
          </div>
        </Card>
      )}

      <Modal
        open={genOpen}
        onClose={() => { if (!generating) setGenOpen(false) }}
        eyebrow="小灯出题"
        title="按薄弱点出几张复习卡"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setGenOpen(false)} disabled={generating}>先不出了</Button>
            <Button onClick={generate} loading={generating} icon={<Sparkles size={15} />}>开始出题</Button>
          </>
        )}
      >
        <div className="form-stack">
          <div className="field">
            <span className="field-label">出几张</span>
            <div className="chip-row">
              {[3, 5, 8, 10].map((n) => (
                <button key={n} type="button" className={`chip ${genCount === n ? 'is-active' : ''}`} onClick={() => setGenCount(n)}>{n} 张</button>
              ))}
            </div>
          </div>
          <label className="field">
            <span className="field-label">主题（可不填）</span>
            <input
              className="input"
              value={genTopic}
              onChange={(e) => setGenTopic(e.target.value)}
              placeholder="留空就按薄弱标签、错题和最近笔记出"
              maxLength={80}
            />
            <span className="field-hint">想专门练某一节，就写“二分边界”“递归”“极限的定义”这种具体主题。</span>
          </label>
          <p className="muted small">题型会混合概念解释、计算、代码阅读和改错。题目会直接进“今天到期”。</p>
          {generating && <div className="inline-loading"><Spinner label="小灯在翻你的记录、写题……" /></div>}
          {genError && <div className="error-box"><strong>这次没出成。</strong><p>{genError}</p></div>}
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="删掉这张复习卡？"
        text="删掉之后就不会再出现了。"
        confirmLabel="删掉"
        danger
        loading={deleting}
        onConfirm={() => void removeItem()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
