import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  CheckCircle2,
  Circle,
  CircleDashed,
  ExternalLink,
  Eye,
  HelpCircle,
  Lightbulb,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import {
  addProblemToReview,
  deleteProblemSet,
  updateProblemStatus,
} from '../lib/exercises'
import { formatTimestamp } from '../lib/dates'
import { toast } from '../lib/bus'
import { Markdown } from '../components/Markdown'
import { RadioMascot } from '../components/Mascot'
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ProgressBar,
  Spinner,
  Tag,
} from '../components/ui'
import type { Problem, ProblemSet } from '../lib/types'

const STATUS_LABEL: Record<Problem['status'], string> = {
  todo: '还没做',
  done: '做完了',
  stuck: '卡住了',
}

function statusIcon(status: Problem['status']) {
  if (status === 'done') return <CheckCircle2 size={15} />
  if (status === 'stuck') return <CircleDashed size={15} />
  return <Circle size={15} />
}

export function ExerciseDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { pushToast, openCheckin } = useApp()
  const set = useLiveQuery(() => (id ? db.problemSets.get(id) : undefined), [id])
  const [reviewed, setReviewed] = useState<Set<string>>(new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  if (set === undefined) {
    return <div className="page-loading"><Spinner label="正在打开习题……" /></div>
  }
  if (!set) {
    return (
      <Card className="empty-card">
        <EmptyState
          title="这套习题找不到了"
        text="可能已被删除，或链接有误。"
          action={<Button onClick={() => navigate('/exercises')}>回到习题列表</Button>}
        />
      </Card>
    )
  }

  const stats = {
    total: set.problems.length,
    done: set.problems.filter((p) => p.status === 'done').length,
    stuck: set.problems.filter((p) => p.status === 'stuck').length,
    todo: set.problems.filter((p) => p.status === 'todo').length,
  }
  const percent = stats.total ? Math.round((stats.done / stats.total) * 100) : 0
  const allDone = stats.total > 0 && stats.done === stats.total

  const setStatus = async (problem: Problem, next: Problem['status']) => {
    const actual = problem.status === next ? 'todo' : next
    const wasAllDone = set.problems.every((p) => p.status === 'done')
    try {
      const updated = await updateProblemStatus(set.id, problem.id, actual)
      if (updated && actual === 'done' && !wasAllDone && updated.problems.every((p) => p.status === 'done')) {
        toast('这套做完了。今日任务也自动打勾了。', 'success')
      } else if (actual === 'stuck') {
    toast('已标记为卡住。可以加入复习。', 'info')
      } else if (actual === 'done') {
    toast('已完成。+5 经验。', 'success')
      }
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '更新失败。', kind: 'error' })
    }
  }

  const review = async (problem: Problem) => {
    try {
      const items = await addProblemToReview(set.id, problem.id)
      if (items.length) {
        setReviewed((prev) => new Set(prev).add(problem.id))
        toast('加入复习了。过几天会再见到它。', 'success')
      }
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '加入复习失败。', kind: 'error' })
    }
  }

  const remove = async () => {
    setDeleting(true)
    try {
      await deleteProblemSet(set.id)
      toast('已删除。', 'success')
      navigate('/exercises')
    } finally {
      setDeleting(false)
    }
  }

  const nextSet = () => {
    const params = new URLSearchParams({ new: '1', topic: set.topic, source: set.source })
    navigate(`/exercises?${params.toString()}`)
  }

  return (
    <div className="exercise-detail page-enter">
      <header className="exercise-head">
        <div>
          <div className="eyebrow mono">{set.source === 'oj' ? 'OJ 真题' : 'AI 自编'} · {set.difficulty}</div>
          <h1>{set.title}</h1>
          <p className="exercise-sub">{set.topic} · {formatTimestamp(set.createdAt)} 生成</p>
        </div>
        <div className="head-actions">
          <Button variant="outline" icon={<RefreshCw size={15} />} onClick={nextSet}>再出一组</Button>
          <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmDelete(true)}>删掉</Button>
        </div>
      </header>

      <Card className="set-overview">
        <div className="set-overview-top">
          <div>
            <span className="mono">{stats.done} / {stats.total} 做完</span>
            <p>{allDone ? '全部完成。' : stats.stuck ? `还有 ${stats.stuck} 道卡住。` : ''}</p>
          </div>
          <span className="set-overview-percent mono">{percent}%</span>
        </div>
        <ProgressBar value={percent} />
        {allDone && (
          <div className="set-complete">
            <CheckCircle2 size={18} />
            <span>全部完成，今日任务已打勾。</span>
            {set.taskId && <Button variant="outline" size="sm" onClick={() => openCheckin(set.taskId!)}>看看今日任务</Button>}
          </div>
        )}
        {set.source === 'oj' && (
          <p className="muted small">OJ 题的链接来自题库或搜索结果。打开后以 OJ 页面题面为准；如果链接失效，换一组或自己搜题名。</p>
        )}
      </Card>

      <div className="problem-list">
        {set.problems.map((problem, index) => (
          <article key={problem.id} className={clsx('problem-card', `is-${problem.status}`)}>
            <div className="problem-head">
              <div className="problem-number mono">{String(index + 1).padStart(2, '0')}</div>
              <div className="problem-head-main">
                <h2>{problem.title}</h2>
                <div className="problem-tags">
                  {problem.oj && <Tag>{problem.oj}</Tag>}
                  {problem.source === 'ai' && <Tag>AI 自编</Tag>}
                  {problem.difficulty && <Tag>{problem.difficulty}</Tag>}
                  {problem.tags?.map((t) => <Tag key={t}>{t}</Tag>)}
                </div>
              </div>
              <span className={`problem-status status-${problem.status}`}>{statusIcon(problem.status)} {STATUS_LABEL[problem.status]}</span>
            </div>

            {problem.source === 'oj' ? (
              <div className="problem-oj">
                {problem.url && (
                  <a className="oj-go" href={problem.url} target="_blank" rel="noreferrer noopener">
                    去 OJ 做这道题 <ExternalLink size={14} />
                  </a>
                )}
              </div>
            ) : (
              <div className="problem-statement">
                <Markdown content={problem.statement || ''} />
              </div>
            )}

            {problem.hint && (
              <details className="problem-extra">
            <summary><Lightbulb size={15} /> 提示</summary>
                <div className="problem-extra-body"><Markdown content={problem.hint} compact /></div>
              </details>
            )}
            {problem.answer && (
              <details className="problem-extra">
            <summary><Eye size={15} /> 答案与解析</summary>
                <div className="problem-extra-body">
                  <div className="eyebrow mono">答案</div>
                  <Markdown content={problem.answer} compact />
                  {problem.explanation && (
                    <>
                      <div className="eyebrow mono" style={{ marginTop: 14 }}>关键步骤 / 易错点</div>
                      <Markdown content={problem.explanation} compact />
                    </>
                  )}
                </div>
              </details>
            )}
            {problem.source === 'oj' && !problem.hint && !problem.answer && (
            <p className="muted small">这道题没有提示。可以在对话里继续问。</p>
            )}

            <div className="problem-actions">
              <div className="problem-status-btns">
                <button type="button" className={`status-btn ${problem.status === 'todo' ? 'is-active' : ''}`} onClick={() => void setStatus(problem, 'todo')}>
                  <Circle size={14} /> 还没做
                </button>
                <button type="button" className={`status-btn is-done ${problem.status === 'done' ? 'is-active' : ''}`} onClick={() => void setStatus(problem, 'done')}>
                  <CheckCircle2 size={14} /> 做完了
                </button>
                <button type="button" className={`status-btn is-stuck ${problem.status === 'stuck' ? 'is-active' : ''}`} onClick={() => void setStatus(problem, 'stuck')}>
                  <CircleDashed size={14} /> 卡住了
                </button>
              </div>
              <Button
                variant="ghost"
                size="sm"
                icon={<RotateCcw size={14} />}
                onClick={() => void review(problem)}
                disabled={reviewed.has(problem.id)}
              >
                {reviewed.has(problem.id) ? '已加入复习' : '加入复习'}
              </Button>
            </div>
          </article>
        ))}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="删除这套习题？"
        text="题目和进度会一起删除。今日任务仍保留。"
        confirmLabel="删除"
        danger
        loading={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}
