import { useState } from 'react'
import {
  CheckCircle2,
  Circle,
  CircleDashed,
  Clock,
  MinusCircle,
  MoreHorizontal,
  Trash2,
  Zap,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { deleteTask, updateTask } from '../lib/actions'
import { todayStr } from '../lib/dates'
import { toast } from '../lib/bus'
import { STATES, DIFFICULTY_LABELS } from '../data/content'
import { Button, ConfirmDialog, IconButton, Modal } from './ui'
import type { StudyTask } from '../lib/types'

const SOURCE_LABEL: Record<StudyTask['source'], string> = {
  plan: '来自规划',
  manual: '自己加的',
  chat: '小灯加的',
  today: '今日安排',
  exercise: '习题',
}

export function TaskCard({ task, showDate = false, className }: { task: StudyTask; showDate?: boolean; className?: string }) {
  const { openCheckin } = useApp()
  const [editOpen, setEditOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [title, setTitle] = useState(task.title)
  const [acceptance, setAcceptance] = useState(task.acceptance)
  const [date, setDate] = useState(task.date)
  const [minutes, setMinutes] = useState(String(task.minutes))
  const [error, setError] = useState('')

  const isDone = task.status === 'done'
  const isPartial = task.status === 'partial'
  const isSkipped = task.status === 'skipped'
  const overdue = task.date < todayStr() && task.status === 'todo'

  const openEditor = () => {
    setTitle(task.title)
    setAcceptance(task.acceptance)
    setDate(task.date)
    setMinutes(String(task.minutes))
    setError('')
    setEditOpen(true)
  }

  const saveEdit = async () => {
    if (!title.trim()) { setError('标题不能空着。'); return }
    if (!acceptance.trim()) { setError('验收标准不能空着。'); return }
    setSaving(true)
    setError('')
    try {
      await updateTask(task.id, {
        title: title.trim(),
        acceptance: acceptance.trim(),
        date,
        minutes: Number(minutes) || task.minutes,
      })
      toast('改好了。', 'success')
      setEditOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : '没改成。')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    setDeleting(true)
    try {
      await deleteTask(task.id)
      toast('删掉了。', 'success')
      setConfirmDelete(false)
      setEditOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : '没删成。')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <article className={clsx('task-card', isDone && 'is-done', isPartial && 'is-partial', isSkipped && 'is-skipped', overdue && 'is-overdue', className)}>
        <button
          type="button"
          className="task-check"
          onClick={() => openCheckin(task.id)}
          aria-label={isDone ? '已做完，点击可修改打卡' : isPartial ? '只做了一半，点击可修改打卡' : isSkipped ? '今天没做，点击可修改打卡' : '打卡'}
        >
          {isDone ? <CheckCircle2 size={23} /> : isPartial ? <CircleDashed size={23} /> : isSkipped ? <MinusCircle size={23} /> : <Circle size={23} />}
        </button>
        <div className="task-main">
          <div className="task-title-row">
            <h3 className="task-title">{task.title}</h3>
            <IconButton label="更多操作" className="task-more" onClick={openEditor}><MoreHorizontal size={17} /></IconButton>
          </div>
          <div className="task-acceptance">
            <span className="task-acceptance-label mono">验收</span>
            <span>{task.acceptance}</span>
          </div>
          {task.note && <p className="task-note">“{task.note}”</p>}
          <div className="task-meta">
            <span><Clock size={13} />{task.minutes} 分钟</span>
            <span><Zap size={13} />{task.xp} 电波值</span>
            <span className="task-source">{SOURCE_LABEL[task.source]}</span>
            {task.difficulty && <span>难度 {task.difficulty}/5 · {DIFFICULTY_LABELS[task.difficulty]}</span>}
            {(showDate || overdue) && <span className={overdue ? 'task-overdue' : ''}>{overdue ? '欠着：' : ''}{task.date}</span>}
            {isPartial && <span className="task-status-label">只做了一半</span>}
            {isSkipped && <span className="task-status-label">今天没做</span>}
          </div>
        </div>
      </article>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        eyebrow="任务"
        title="改一下这条任务"
        footer={(
          <>
            <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmDelete(true)}>删掉</Button>
            <span className="grow" />
            <Button variant="ghost" onClick={() => setEditOpen(false)}>取消</Button>
            <Button onClick={saveEdit} loading={saving}>保存</Button>
          </>
        )}
      >
        <div className="form-stack">
          <label className="field">
            <span className="field-label">任务</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
          </label>
          <label className="field">
            <span className="field-label">{STATES.acceptance.label}</span>
            <textarea className="textarea" rows={2} value={acceptance} onChange={(e) => setAcceptance(e.target.value)} maxLength={180} />
            <span className="field-hint">{STATES.acceptance.hint}</span>
          </label>
          <div className="form-row">
            <label className="field">
              <span className="field-label">日期</span>
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">预计分钟</span>
              <input className="input" type="number" min={5} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </label>
          </div>
          {error && <p className="form-error">{error}</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="删掉这条任务？"
        text="删掉之后找不回来。已经拿到的电波值不会扣。"
        confirmLabel="删掉"
        danger
        loading={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  )
}
