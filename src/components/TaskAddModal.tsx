import { useEffect, useState } from 'react'
import { addTask } from '../lib/actions'
import { todayStr } from '../lib/dates'
import { toast } from '../lib/bus'
import { Button, Modal } from './ui'
import { STATES } from '../data/content'

export function TaskAddModal({
  open,
  onClose,
  defaultDate,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  defaultDate?: string
  onCreated?: (id: string) => void
}) {
  const [title, setTitle] = useState('')
  const [acceptance, setAcceptance] = useState('')
  const [minutes, setMinutes] = useState('30')
  const [date, setDate] = useState(defaultDate || todayStr())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setTitle('')
      setAcceptance('')
      setMinutes('30')
      setDate(defaultDate || todayStr())
      setError('')
      setSaving(false)
    }
  }, [open, defaultDate])

  const save = async () => {
    if (!title.trim()) { setError('先写一件具体的小事。'); return }
    setSaving(true)
    setError('')
    try {
      const task = await addTask({
        title: title.trim(),
        acceptance: acceptance.trim() || undefined,
        minutes: Number(minutes) || 30,
        date,
        source: 'manual',
      })
      toast('加好了。', 'success')
      onCreated?.(task.id)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '没加上。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="新任务"
      title="写一件今天能做完的小事"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button onClick={save} loading={saving}>加上</Button>
        </>
      )}
    >
      <div className="form-stack">
        <label className="field">
          <span className="field-label">任务</span>
          <input
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例：读完 CS61A 第 1.3 节，做 3 道练习"
            maxLength={100}
            autoFocus
          />
        </label>
        <label className="field">
          <span className="field-label">{STATES.acceptance.label}</span>
          <textarea
            className="textarea"
            rows={2}
            value={acceptance}
            onChange={(e) => setAcceptance(e.target.value)}
            placeholder={STATES.acceptance.placeholder}
            maxLength={180}
          />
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
  )
}
