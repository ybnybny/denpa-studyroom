import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Circle, CircleDashed, MinusCircle } from 'lucide-react'
import { db } from '../lib/db'
import { checkinTask, resetCheckin } from '../lib/actions'
import { Button, Modal } from './ui'
import { STATES } from '../data/content'
import { toast } from '../lib/bus'
import type { Checkin, StudyTask, TaskStatus } from '../lib/types'

export interface CheckinResult {
  task: StudyTask
  checkin: Checkin
  xpDelta: number
  status: TaskStatus
}

export function CheckinSheet({
  taskId,
  onClose,
  onSaved,
}: {
  taskId: string | null
  onClose: () => void
  onSaved: (result: CheckinResult) => void
}) {
  const task = useLiveQuery(() => (taskId ? db.tasks.get(taskId) : undefined), [taskId])
  const [status, setStatus] = useState<TaskStatus>('done')
  const [difficulty, setDifficulty] = useState<number | undefined>(undefined)
  const [reason, setReason] = useState<string>('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!taskId) return
    setStatus('done')
    setDifficulty(undefined)
    setReason('')
    setNote('')
    setError('')
    setSaving(false)
    void db.tasks.get(taskId).then((t) => {
      if (!t) return
      if (t.status === 'done' || t.status === 'partial' || t.status === 'skipped') setStatus(t.status)
      if (t.difficulty) setDifficulty(t.difficulty)
      if (t.note) setNote(t.note)
    })
  }, [taskId])

  if (!taskId) return null
  const open = !!taskId

  const save = async () => {
    if (!task) return
    setSaving(true)
    setError('')
    try {
      const reasonLabel = STATES.reasons.options.find((r) => r.id === reason)?.label
      const finalNote = [reasonLabel, note.trim()].filter(Boolean).join('；')
      const result = await checkinTask(task.id, {
        status: status as 'done' | 'partial' | 'skipped',
        difficulty: difficulty as 1 | 2 | 3 | 4 | 5 | undefined,
        note: finalNote || undefined,
      })
      const line = status === 'done' ? STATES.checkin.doneLine : status === 'partial' ? STATES.checkin.halfLine : STATES.checkin.missedLine
      toast(line, status === 'done' ? 'success' : 'info')
      onSaved({ task: result.task, checkin: result.checkin, xpDelta: result.xpDelta, status: result.task.status })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '没记上，再试一次。')
    } finally {
      setSaving(false)
    }
  }

  const reset = async () => {
    if (!task) return
    setSaving(true)
    try {
      await resetCheckin(task.id)
      toast('打卡撤掉了。', 'info')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '没撤成。')
    } finally {
      setSaving(false)
    }
  }

  const statusOptions: { value: TaskStatus; label: string; icon: typeof Check; hint: string }[] = [
    { value: 'done', label: STATES.checkin.done, icon: Check, hint: '验收标准达到了' },
    { value: 'partial', label: STATES.checkin.half, icon: CircleDashed, hint: '做了，但没做完' },
    { value: 'skipped', label: STATES.checkin.missed, icon: MinusCircle, hint: '今天没动' },
  ]

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow={STATES.acceptance.label}
      title={STATES.checkin.prompt}
      footer={(
        <>
          {task && task.status !== 'todo' && (
            <Button variant="ghost" onClick={reset} disabled={saving}>撤销打卡</Button>
          )}
          <span className="grow" />
          <Button variant="ghost" onClick={onClose} disabled={saving}>先不记</Button>
          <Button onClick={save} loading={saving}>记下来</Button>
        </>
      )}
    >
      {task ? (
        <div className="checkin-body">
          <div className="checkin-task">
            <h3>{task.title}</h3>
            <p className="checkin-acceptance"><span className="mono small">验收</span> {task.acceptance}</p>
            <p className="muted small">计划 {task.minutes} 分钟 · 完成可得 {task.xp} 电波值</p>
          </div>
          <div className="checkin-options">
            {statusOptions.map((opt) => {
              const Icon = opt.icon
              return (
                <button
                  key={opt.value}
                  type="button"
                  className={`checkin-option ${status === opt.value ? 'is-active' : ''} status-${opt.value}`}
                  onClick={() => setStatus(opt.value)}
                >
                  <Icon size={20} />
                  <span>
                    <strong>{opt.label}</strong>
                    <em>{opt.hint}</em>
                  </span>
                </button>
              )
            })}
          </div>
          {status !== 'done' && (
            <div className="checkin-field">
              <div className="field-label">{STATES.reasons.prompt}</div>
              <div className="chip-row">
                {STATES.reasons.options.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`chip ${reason === r.id ? 'is-active' : ''}`}
                    onClick={() => setReason(reason === r.id ? '' : r.id)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="checkin-field">
            <div className="field-label">{STATES.difficulty.label} <span className="muted small">{STATES.difficulty.hint}</span></div>
            <div className="difficulty-row">
              {STATES.difficulty.options.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  className={`difficulty-btn ${difficulty === d.value ? 'is-active' : ''}`}
                  onClick={() => setDifficulty(difficulty === d.value ? undefined : d.value)}
                  title={d.label}
                >
                  <span className="difficulty-num mono">{d.value}</span>
                  <span className="difficulty-label">{d.label}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="checkin-field">
            <label className="field-label" htmlFor="checkin-note">留一句话（可不写）</label>
            <textarea
              id="checkin-note"
              className="textarea"
              rows={2}
              placeholder={STATES.reasons.otherPlaceholder}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
            />
            <div className="field-hint">如果没做完，写一句卡在哪，小灯调整计划时会看。</div>
          </div>
          {error && <p className="form-error">{error}</p>}
        </div>
      ) : (
        <p className="muted">这条任务找不到了，可能被删掉了。</p>
      )}
    </Modal>
  )
}
