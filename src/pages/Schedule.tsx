import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BookOpen,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageSquare,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import { addSchedule, deleteSchedule, updateSchedule } from '../lib/actions'
import { createConversation } from '../lib/chat'
import { generateTodayTasks } from '../lib/notes'
import { eventTimeLabel, formatCN, monthLabel, relativeDayLabel, todayStr, weekDates, weekdayShort, addDays } from '../lib/dates'
import { expandEvents, eventsOnDate } from '../lib/schedule'
import { toast } from '../lib/bus'
import type { ScheduleCategory, ScheduleEvent } from '../lib/types'
import { TaskCard } from '../components/TaskCard'
import { TaskAddModal } from '../components/TaskAddModal'
import { Button, Card, ConfirmDialog, EmptyState, IconButton, Modal, PageHeader } from '../components/ui'
import { RadioMascot } from '../components/Mascot'

const CATEGORY_LABEL: Record<ScheduleCategory, string> = {
  study: '学习',
  class: '课程',
  exam: '考试',
  life: '生活',
  other: '其他',
}

function EventEditor({
  event,
  defaultDate,
  onClose,
}: {
  event: ScheduleEvent | 'new' | null
  defaultDate: string
  onClose: () => void
}) {
  const isNew = event === 'new'
  const current = event && event !== 'new' ? event : null
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(defaultDate)
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [category, setCategory] = useState<ScheduleCategory>('study')
  const [repeat, setRepeat] = useState<'none' | 'weekly'>('none')
  const [repeatUntil, setRepeatUntil] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!event) return
    if (current) {
      setTitle(current.title)
      setDate(current.date)
      setStartTime(current.startTime || '')
      setEndTime(current.endTime || '')
      setCategory(current.category)
      setRepeat(current.repeat)
      setRepeatUntil(current.repeatUntil || '')
      setNote(current.note || '')
    } else {
      setTitle('')
      setDate(defaultDate)
      setStartTime('')
      setEndTime('')
      setCategory('study')
      setRepeat('none')
      setRepeatUntil('')
      setNote('')
    }
    setError('')
    setSaving(false)
    setConfirmDelete(false)
  }, [event, defaultDate])

  const save = async () => {
    if (!title.trim()) { setError('先写个标题。'); return }
    if (!date) { setError('选一下日期。'); return }
    if (startTime && endTime && endTime < startTime) { setError('结束时间不能早于开始时间。'); return }
    setSaving(true)
    setError('')
    try {
      if (current) {
        await updateSchedule(current.id, {
          title: title.trim(),
          date,
          startTime: startTime || null,
          endTime: endTime || null,
          category,
          repeat,
          repeatUntil: repeat === 'weekly' ? (repeatUntil || null) : null,
          note: note.trim() || null,
        })
        toast('日程改好了。', 'success')
      } else {
        await addSchedule({
          title: title.trim(),
          date,
          startTime: startTime || undefined,
          endTime: endTime || undefined,
          category,
          repeat,
          repeatUntil: repeat === 'weekly' ? (repeatUntil || undefined) : undefined,
          note: note.trim() || undefined,
          source: 'manual',
        })
        toast('记进日程了。', 'success')
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '没存上。')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!current) return
    setSaving(true)
    try {
      await deleteSchedule(current.id)
      toast('删掉了。', 'success')
      setConfirmDelete(false)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '没删成。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Modal
        open={!!event}
        onClose={onClose}
        eyebrow={current ? '改日程' : '新日程'}
        title={current ? current.title : '加一条固定安排'}
        footer={(
          <>
            {current && <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setConfirmDelete(true)}>删掉</Button>}
            <span className="grow" />
            <Button variant="ghost" onClick={onClose}>取消</Button>
            <Button onClick={save} loading={saving}>{current ? '保存' : '记进去'}</Button>
          </>
        )}
      >
        <div className="form-stack">
          <label className="field">
            <span className="field-label">标题</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例：周三晚上线性代数课" maxLength={100} autoFocus />
          </label>
          <div className="form-row">
            <label className="field">
              <span className="field-label">日期</span>
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">类型</span>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value as ScheduleCategory)}>
                {Object.entries(CATEGORY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <div className="form-row">
            <label className="field">
              <span className="field-label">开始（可不填）</span>
              <input className="input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">结束（可不填）</span>
              <input className="input" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </label>
          </div>
          <div className="field">
            <span className="field-label">重复</span>
            <div className="chip-row">
              <button type="button" className={`chip ${repeat === 'none' ? 'is-active' : ''}`} onClick={() => setRepeat('none')}>只这一次</button>
              <button type="button" className={`chip ${repeat === 'weekly' ? 'is-active' : ''}`} onClick={() => setRepeat('weekly')}>每周重复</button>
            </div>
          </div>
          {repeat === 'weekly' && (
            <label className="field">
              <span className="field-label">重复到（可不填）</span>
              <input className="input" type="date" value={repeatUntil} onChange={(e) => setRepeatUntil(e.target.value)} min={date} />
              <span className="field-hint">不填就一直重复。改/删会改整条系列。</span>
            </label>
          )}
          <label className="field">
            <span className="field-label">备注（可不写）</span>
            <textarea className="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="教室、要带的东西、老师留的页面……" maxLength={300} />
          </label>
          {error && <p className="form-error">{error}</p>}
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmDelete}
        title="删掉这条日程？"
        text={current?.repeat === 'weekly' ? '这是一条每周重复的日程，会整条删掉。' : '删掉之后找不回来。'}
        confirmLabel="删掉"
        danger
        loading={saving}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  )
}

export function Schedule() {
  const navigate = useNavigate()
  const { settings, pushToast } = useApp()
  const today = todayStr()
  const [selected, setSelected] = useState(today)
  const [eventEditor, setEventEditor] = useState<ScheduleEvent | 'new' | null>(null)
  const [taskAddOpen, setTaskAddOpen] = useState(false)
  const [generating, setGenerating] = useState(false)

  const events = useLiveQuery(() => db.schedule.toArray(), []) || []
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) || []
  const week = weekDates(selected)
  const weekStart = week[0]
  const weekEnd = week[6]
  const weekEvents = useMemo(() => expandEvents(events, weekStart, weekEnd), [events, weekStart, weekEnd])
  const eventCount = useMemo(() => {
    const map = new Map<string, number>()
    for (const o of weekEvents) map.set(o.date, (map.get(o.date) || 0) + 1)
    return map
  }, [weekEvents])
  const taskCount = useMemo(() => {
    const map = new Map<string, number>()
    for (const t of tasks) {
      if (t.date >= weekStart && t.date <= weekEnd && t.status === 'todo') map.set(t.date, (map.get(t.date) || 0) + 1)
    }
    return map
  }, [tasks, weekStart, weekEnd])

  const dayEvents = useMemo(() => eventsOnDate(events, selected), [events, selected])
  const dayTasks = useMemo(() => {
    const order: Record<string, number> = { todo: 0, partial: 1, done: 2, skipped: 3 }
    return tasks.filter((t) => t.date === selected).sort((a, b) => order[a.status] - order[b.status] || a.createdAt - b.createdAt)
  }, [tasks, selected])
  const overdue = useMemo(() => selected === today ? tasks.filter((t) => t.date < today && t.status === 'todo').sort((a, b) => b.date.localeCompare(a.date)) : [], [tasks, selected, today])

  const arrangeToday = async () => {
    if (generating) return
    setGenerating(true)
    try {
      const result = await generateTodayTasks({ settings })
      toast(result.summary || '今天的安排排好了。', 'success')
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '这次没排出来。', kind: 'error' })
    } finally {
      setGenerating(false)
    }
  }

  const askTutorToEdit = async () => {
    try {
      const convo = await createConversation({ mode: 'guide', title: '改日程' })
      navigate(`/chat/${convo.id}`)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '没打开对话。', kind: 'error' })
    }
  }

  return (
    <div className="schedule-page page-enter">
      <PageHeader
        eyebrow="SCHEDULE"
        title="日程"
        sub="课、考试、固定安排都放这里。也可以直接对小灯说：把周三的课挪到周四晚上八点。"
        action={<Button icon={<CalendarPlus size={16} />} onClick={() => setEventEditor('new')}>加日程</Button>}
      />

      <Card className="week-card">
        <div className="week-head">
          <div className="week-nav">
            <IconButton label="上一周" onClick={() => setSelected(addDays(selected, -7))}><ChevronLeft size={18} /></IconButton>
            <div className="week-month">
              <strong>{monthLabel(selected)}</strong>
              <span className="mono">{selected === today ? '这一周' : `${formatCN(weekStart, false)} – ${formatCN(weekEnd, false)}`}</span>
            </div>
            <IconButton label="下一周" onClick={() => setSelected(addDays(selected, 7))}><ChevronRight size={18} /></IconButton>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setSelected(today)}>回到今天</Button>
        </div>
        <div className="week-grid" role="tablist" aria-label="一周日期">
          {week.map((date) => {
            const isToday = date === today
            const isSelected = date === selected
            const eCount = eventCount.get(date) || 0
            const tCount = taskCount.get(date) || 0
            return (
              <button
                key={date}
                type="button"
                role="tab"
                aria-selected={isSelected}
                className={clsx('week-day', isSelected && 'is-selected', isToday && 'is-today')}
                onClick={() => setSelected(date)}
              >
                <span className="week-day-name mono">{weekdayShort(date)}</span>
                <span className="week-day-num">{Number(date.slice(8, 10))}</span>
                <span className="week-day-dots" aria-hidden="true">
                  {Array.from({ length: Math.min(3, eCount) }).map((_, i) => <i key={`e${i}`} className="dot-event" />)}
                  {Array.from({ length: Math.min(3, tCount) }).map((_, i) => <i key={`t${i}`} className="dot-task" />)}
                </span>
              </button>
            )
          })}
        </div>
        <div className="week-legend mono">
          <span><i className="dot-event" /> 日程</span>
          <span><i className="dot-task" /> 待办任务</span>
          <span className="week-legend-tip">点上面任意一天看当天安排</span>
        </div>
      </Card>

      <div className="schedule-day-head">
        <div>
          <div className="eyebrow mono">DAY VIEW</div>
          <h2>{relativeDayLabel(selected, today)} · {formatCN(selected)}</h2>
        </div>
        <div className="head-actions">
          <Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setTaskAddOpen(true)}>加任务</Button>
          {selected === today && (
            <Button variant="ghost" size="sm" icon={<CalendarDays size={14} />} onClick={arrangeToday} loading={generating}>让电台安排今天</Button>
          )}
        </div>
      </div>

      <div className="schedule-columns">
        <section className="schedule-col">
          <div className="col-head">
            <h3><Clock size={16} /> 固定安排</h3>
            <span className="mono">{dayEvents.length} 条</span>
          </div>
          {dayEvents.length === 0 ? (
            <Card className="empty-card is-small">
              <EmptyState
                title="这天没有固定安排"
                text="有课、有考试、有约，就记一条。没有也不丢人。"
                action={<Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setEventEditor('new')}>加一条日程</Button>}
              />
            </Card>
          ) : (
            <div className="event-list">
              {dayEvents.map(({ key, event }) => (
                <button key={key} type="button" className={`event-card cat-${event.category}`} onClick={() => setEventEditor(event)}>
                  <span className="event-time mono">{eventTimeLabel(event.startTime, event.endTime)}</span>
                  <span className="event-main">
                    <strong>{event.title}</strong>
                    {event.note && <em>{event.note}</em>}
                    <span className="event-tags">
                      <span className="tag">{CATEGORY_LABEL[event.category]}</span>
                      {event.repeat === 'weekly' && <span className="tag"><Repeat size={11} /> 每周</span>}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="schedule-col">
          <div className="col-head">
            <h3><BookOpen size={16} /> 可打卡任务</h3>
            <span className="mono">{dayTasks.length} 件</span>
          </div>
          {overdue.length > 0 && (
            <div className="overdue-block">
              <div className="overdue-title mono">欠着的 · {overdue.length}</div>
              <div className="task-list">
                {overdue.map((task) => <TaskCard key={task.id} task={task} showDate />)}
              </div>
            </div>
          )}
          {dayTasks.length === 0 ? (
            <Card className="empty-card is-small">
              <EmptyState
                illustration={<RadioMascot size={110} />}
                title="这天还没有任务"
                text="可以加一条，也可以让电台根据规划安排。"
                action={(
                  <div className="empty-actions">
                    <Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setTaskAddOpen(true)}>加任务</Button>
                    {selected === today && <Button size="sm" icon={<CalendarDays size={14} />} onClick={arrangeToday} loading={generating}>让电台安排</Button>}
                  </div>
                )}
              />
            </Card>
          ) : (
            <div className="task-list">
              {dayTasks.map((task) => <TaskCard key={task.id} task={task} />)}
            </div>
          )}
        </section>
      </div>

      <Card className="schedule-chat-hint">
        <MessageSquare size={18} />
        <div>
          <strong>不想自己点？直接说一句。</strong>
          <p>“把周三的课挪到周四晚上八点”“明天下午加一个小时刷题”“把今天最难的题排到上午”。</p>
        </div>
        <Button variant="outline" size="sm" onClick={askTutorToEdit}>去和小灯说</Button>
      </Card>

      <EventEditor event={eventEditor} defaultDate={selected} onClose={() => setEventEditor(null)} />
      <TaskAddModal open={taskAddOpen} onClose={() => setTaskAddOpen(false)} defaultDate={selected} />
    </div>
  )
}
