import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  Circle,
  Focus,
  Image as ImageIcon,
  Languages,
  MessageSquare,
  Plus,
  RefreshCw,
  Target,
  Zap,
} from 'lucide-react'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import { activePlan } from '../lib/context'
import { claimDailyReward, getDailyState, levelInfo } from '../lib/progression'
import { eventsOnDate } from '../lib/schedule'
import { generateTodayTasks } from '../lib/notes'
import { createConversation } from '../lib/chat'
import { currentFullDate, eventTimeLabel, formatCN, todayStr } from '../lib/dates'
import { getTodayPage, type TodayEvent } from '../lib/today'
import { toast } from '../lib/bus'
import { STATES } from '../data/content'
import { TaskCard } from '../components/TaskCard'
import { TaskAddModal } from '../components/TaskAddModal'
import { Button, Card, EmptyState, ProgressBar, SectionHead } from '../components/ui'
import type { StudyTask } from '../lib/types'

export function Home() {
  const { settings, pushToast } = useApp()
  const navigate = useNavigate()
  const today = todayStr()
  const info = levelInfo(settings.xp)
  const [addOpen, setAddOpen] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [creating, setCreating] = useState<'ask' | 'grade' | ''>('')
  const [claiming, setClaiming] = useState(false)
  const [todayEvents, setTodayEvents] = useState<TodayEvent[] | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)

  const daily = useLiveQuery(() => getDailyState(), [settings.xp])
  const tasks = useLiveQuery(async () => {
    const all = await db.tasks.toArray()
    const todayTasks = all.filter((t) => t.date === today)
    const overdue = all.filter((t) => t.date < today && t.status === 'todo').sort((a, b) => b.date.localeCompare(a.date))
    const order: Record<StudyTask['status'], number> = { todo: 0, partial: 1, done: 2, skipped: 3 }
    todayTasks.sort((a, b) => order[a.status] - order[b.status] || a.createdAt - b.createdAt)
    return { todayTasks, overdue }
  }, [today, settings.xp])
  const events = useLiveQuery(async () => eventsOnDate(await db.schedule.toArray(), today), [today])
  const recentChats = useLiveQuery(async () => {
    const list = await db.conversations.toArray()
    return list.filter((c) => !c.archived).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
  }, [])
  const recentNotes = useLiveQuery(async () => {
    const list = await db.notes.toArray()
    return list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
  }, [])
  const planData = useLiveQuery(async () => {
    const plan = await activePlan()
    if (!plan) return null
    const planTasks = await db.tasks.where('planId').equals(plan.id).toArray()
    const total = planTasks.length
    const done = planTasks.filter((t) => t.status === 'done').length
    const partial = planTasks.filter((t) => t.status === 'partial').length
    const percent = total ? Math.round(((done + partial * 0.5) / total) * 100) : 0
    const currentDay = plan.daysPlan.find((d) => d.date >= today) || plan.daysPlan.at(-1)
    const phase = currentDay ? plan.phases[currentDay.phase] : plan.phases[0]
    return { plan, total, done, percent, currentDay, phase }
  }, [today, settings.xp])

  useEffect(() => {
    let cancelled = false
    if (!settings.apiKey?.trim()) return
    setHistoryLoading(true)
    getTodayPage(settings)
      .then((list) => { if (!cancelled) setTodayEvents(list) })
      .catch(() => { if (!cancelled) setTodayEvents([]) })
      .finally(() => { if (!cancelled) setHistoryLoading(false) })
    return () => { cancelled = true }
  }, [settings.apiKey, today])

  const todayDone = tasks?.todayTasks.filter((t) => t.status === 'done' || t.status === 'partial').length || 0
  const todayTotal = tasks?.todayTasks.length || 0

  const refreshHistory = async () => {
    try { window.localStorage.removeItem('studyroom-daypage-v1') } catch { /* ignore */ }
    setHistoryLoading(true)
    try {
      const list = await getTodayPage(settings)
      setTodayEvents(list)
    } catch {
      setTodayEvents([])
    } finally {
      setHistoryLoading(false)
    }
  }

  const openChat = async (mode: 'guide' | 'direct' | 'grade') => {
    setCreating(mode === 'guide' ? 'ask' : 'grade')
    try {
      const convo = await createConversation({ mode })
      navigate(`/chat/${convo.id}${mode === 'grade' ? '?pick=1' : ''}`)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '创建对话失败。', kind: 'error' })
    } finally {
      setCreating('')
    }
  }

  const arrangeToday = async () => {
    if (generating) return
    setGenerating(true)
    try {
      const result = await generateTodayTasks({ settings })
      toast(result.summary || `已安排 ${result.tasks.length} 项任务。`, 'success')
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '安排失败，请重试。', kind: 'error' })
    } finally {
      setGenerating(false)
    }
  }

  const claim = async () => {
    if (claiming) return
    setClaiming(true)
    try {
      await claimDailyReward()
      toast('已领取 +20 经验。', 'success')
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '领取失败。', kind: 'error' })
    } finally {
      setClaiming(false)
    }
  }

  const quickActions = [
    { key: 'ask', label: '答疑', icon: MessageSquare, action: () => openChat(settings.defaultChatMode || 'guide') },
    { key: 'grade', label: '批改', icon: ImageIcon, action: () => openChat('grade') },
    { key: 'exercise', label: '出题', icon: Target, action: () => navigate('/exercises?new=1') },
    { key: 'translate', label: '翻译', icon: Languages, action: () => navigate('/translate') },
  ]

  return (
    <div className="home page-enter">
      <header className="home-head">
        <div>
          <div className="eyebrow mono">{currentFullDate()}</div>
          <h1>今日</h1>
        </div>
        <div className="home-stats mono">
          <span>Lv.{info.level} · {info.title}</span>
          <span>{settings.xp} 经验</span>
          <span>连续 {daily?.streak ?? 0} 天</span>
        </div>
      </header>

      <div className="home-level">
        <ProgressBar value={info.progress * 100} />
        <span className="mono muted">{info.currentXp} / {info.levelSpan} XP</span>
      </div>

      <section className="quick-actions" aria-label="快捷入口">
        {quickActions.map((item) => {
          const Icon = item.icon
          const busy = creating && ((item.key === 'ask' && creating === 'ask') || (item.key === 'grade' && creating === 'grade'))
          return (
            <button key={item.key} type="button" className="quick-action" onClick={item.action} disabled={!!busy}>
              <Icon size={19} strokeWidth={1.7} />
              <span>{busy ? '打开中…' : item.label}</span>
              <ArrowRight size={14} className="quick-arrow" />
            </button>
          )
        })}
      </section>

      <section className="home-block">
        <SectionHead
          title="今日任务"
          sub={todayTotal ? `${todayDone} / ${todayTotal}` : undefined}
          action={(
            <div className="head-actions">
              <Button variant="ghost" size="sm" icon={<RefreshCw size={14} />} onClick={arrangeToday} loading={generating}>自动安排</Button>
              <Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>添加</Button>
            </div>
          )}
        />
        {tasks?.overdue && tasks.overdue.length > 0 && (
          <div className="overdue-block">
            <div className="overdue-title mono">未完成 · {tasks.overdue.length}</div>
            <div className="task-list">
              {tasks.overdue.map((task) => <TaskCard key={task.id} task={task} showDate />)}
            </div>
          </div>
        )}
        {tasks?.todayTasks.length ? (
          <div className="task-list">
            {tasks.todayTasks.map((task) => <TaskCard key={task.id} task={task} />)}
          </div>
        ) : (
          <Card className="empty-card">
            <EmptyState
              title={STATES.home.noTasks.title}
              action={(
                <div className="empty-actions">
                  <Button size="sm" icon={<RefreshCw size={14} />} onClick={arrangeToday} loading={generating}>自动安排</Button>
                  <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>添加任务</Button>
                </div>
              )}
            />
          </Card>
        )}
      </section>

      <section className="home-block">
        {planData ? (
          <article className="plan-brief card">
            <div className="plan-brief-top">
              <div>
                <div className="eyebrow mono">学习规划 · {planData.phase?.title || '进行中'}</div>
                <h2>{planData.plan.title}</h2>
                <p className="plan-brief-focus">
                  {planData.currentDay ? `${formatCN(planData.currentDay.date, false)} · ${planData.currentDay.focus}` : planData.plan.goal}
                </p>
              </div>
              <div className="plan-brief-ring" aria-label={`进度 ${planData.percent}%`}>
                <span className="mono">{planData.percent}%</span>
              </div>
            </div>
            <ProgressBar value={planData.percent} />
            <div className="plan-brief-foot">
              <span className="muted small">{planData.done} / {planData.total} 项 · 每天约 {planData.plan.minutesPerDay} 分钟</span>
              <Button variant="ghost" size="sm" onClick={() => navigate('/plan')}>查看 <ChevronRight size={14} /></Button>
            </div>
          </article>
        ) : (
          <article className="plan-cta card">
            <div>
              <h2>{STATES.home.noPlan.title}</h2>
            </div>
            <Button onClick={() => navigate('/plan')} icon={<Target size={15} />}>排一个</Button>
          </article>
        )}
      </section>

      {events && events.length > 0 && (
        <section className="home-block">
          <SectionHead
            title="今日日程"
            action={<Button variant="ghost" size="sm" onClick={() => navigate('/schedule')}>查看 <ChevronRight size={14} /></Button>}
          />
          <Card className="mini-agenda">
            {events.map(({ key, event }) => (
              <div key={key} className="mini-agenda-row">
                <span className="mini-agenda-time mono">{eventTimeLabel(event.startTime, event.endTime)}</span>
                <span className="mini-agenda-dot" aria-hidden="true" />
                <span className="mini-agenda-title">{event.title}</span>
              </div>
            ))}
          </Card>
        </section>
      )}

      {settings.gamification && daily && (
        <section className="home-block">
          <SectionHead title={STATES.daily.questTitle} />
          <Card className="daily-card">
            <div className="daily-quests">
              {daily.quests.map((quest) => (
                <div key={quest.id} className={`daily-quest ${quest.done ? 'is-done' : ''}`}>
                  <button
                    type="button"
                    className="daily-check"
                    onClick={() => {
                      if (quest.id === 'focus') navigate('/focus')
                      else if (quest.id === 'output') navigate('/chat')
                      else document.querySelector('.task-list')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    }}
                    aria-label={quest.title}
                  >
                    {quest.done ? <Check size={15} /> : <Circle size={15} />}
                  </button>
                  <div className="daily-quest-text">
                    <strong>{quest.title}</strong>
                  </div>
                  <span className="daily-progress mono">
                    {quest.id === 'focus' ? `${Math.min(quest.progress, quest.target)}/${quest.target} 分` : `${quest.progress}/${quest.target}`}
                  </span>
                </div>
              ))}
            </div>
            <div className="daily-foot">
              {daily.claimed ? (
                <div className="daily-locked">
                  <strong>{STATES.daily.allDoneClaimedLine}</strong>
                  <span className="tag">+20 经验已领取</span>
                </div>
              ) : daily.allDone ? (
                <div className="daily-ready">
                  <strong>{STATES.daily.allDoneLine}</strong>
                  <Button onClick={claim} loading={claiming} icon={<Zap size={15} />}>{STATES.daily.claimButton}</Button>
                </div>
              ) : (
                <div className="daily-locked">
                  <span className="muted small">三项都完成后可领取 +20 经验。</span>
                </div>
              )}
            </div>
          </Card>
        </section>
      )}

      <section className="home-block">
        <Card className="focus-strip">
          <div className="focus-strip-text">
            <h2>专注</h2>
            <p className="muted small">25 / 50 / 90 分钟，或只做 2 分钟。</p>
          </div>
          <Button variant="outline" onClick={() => navigate('/focus')} icon={<Focus size={16} />}>开始专注</Button>
        </Card>
      </section>

      <section className="home-block">
        <SectionHead
          title="历史上的今天"
          action={<Button variant="ghost" size="sm" icon={<RefreshCw size={14} />} onClick={() => void refreshHistory()} loading={historyLoading}>刷新</Button>}
        />
        <Card className="today-card">
          {historyLoading && todayEvents === null ? (
            <p className="muted small">正在读取……</p>
          ) : todayEvents && todayEvents.length > 0 ? (
            <div className="today-events">
              {todayEvents.map((event, i) => (
                <div key={`${event.year}-${i}`} className="today-event">
                  <span className="today-year mono">{event.year}</span>
                  <div>
                    <strong>{event.title}</strong>
                    <p>{event.detail}</p>
                    {event.sourceUrl && (
                      <a href={event.sourceUrl} target="_blank" rel="noreferrer" className="today-source">
                        {event.sourceTitle || '搜索'}
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small">暂时没有取到内容。点“刷新”重试。</p>
          )}
        </Card>
      </section>

      {((recentChats && recentChats.length > 0) || (recentNotes && recentNotes.length > 0)) && (
        <section className="home-block">
          <SectionHead title="接着上次" />
          <Card className="recent-card">
            {recentChats?.map((chat) => (
              <Link key={chat.id} to={`/chat/${chat.id}`} className="recent-row">
                <MessageSquare size={16} />
                <span className="recent-title">{chat.title}</span>
                <ChevronRight size={14} />
              </Link>
            ))}
            {recentNotes?.map((note) => (
              <Link key={note.id} to={`/notes/${note.id}`} className="recent-row">
                <CalendarDays size={16} />
                <span className="recent-title">{note.title}</span>
                <ChevronRight size={14} />
              </Link>
            ))}
          </Card>
        </section>
      )}

      <TaskAddModal open={addOpen} onClose={() => setAddOpen(false)} defaultDate={today} />
    </div>
  )
}
