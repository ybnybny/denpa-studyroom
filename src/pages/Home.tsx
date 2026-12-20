import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  Circle,
  Focus,
  Gift,
  Image as ImageIcon,
  Languages,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import { activePlan } from '../lib/context'
import { claimDailySupply, getDailyState, levelInfo } from '../lib/progression'
import { eventsOnDate } from '../lib/schedule'
import { generateTodayTasks } from '../lib/notes'
import { createConversation } from '../lib/chat'
import { currentFullDate, eventTimeLabel, formatCN, greetingForNow, todayStr } from '../lib/dates'
import { pickByDate } from '../lib/pick'
import { toast } from '../lib/bus'
import {
  DAILY_LINES,
  HINTS,
  STATES,
  SUPPLY_ITEMS,
  type DailyLine,
} from '../data/content'
import { RadioMascot, SupplyGlyph, WaveLines } from '../components/Mascot'
import { TaskCard } from '../components/TaskCard'
import { TaskAddModal } from '../components/TaskAddModal'
import { Button, Card, EmptyState, ProgressBar, SectionHead } from '../components/ui'
import type { Plan, StudyTask } from '../lib/types'

export function Home() {
  const { settings, pushToast } = useApp()
  const navigate = useNavigate()
  const today = todayStr()
  const info = levelInfo(settings.xp)
  const [addOpen, setAddOpen] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [creating, setCreating] = useState<'ask' | 'grade' | ''>('')
  const [claiming, setClaiming] = useState(false)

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

  const line: DailyLine = pickByDate(DAILY_LINES, today)
  const todayDone = tasks?.todayTasks.filter((t) => t.status === 'done' || t.status === 'partial').length || 0
  const todayTotal = tasks?.todayTasks.length || 0
  const heroProgress = todayTotal > 0 ? (todayDone / todayTotal) * 100 : (planData?.percent || 0)
  const hint = pickByDate(HINTS, today)

  const openChat = async (mode: 'guide' | 'direct' | 'grade') => {
    setCreating(mode === 'guide' ? 'ask' : 'grade')
    try {
      const convo = await createConversation({ mode })
      navigate(`/chat/${convo.id}${mode === 'grade' ? '?pick=1' : ''}`)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '没开成对话。', kind: 'error' })
    } finally {
      setCreating('')
    }
  }

  const arrangeToday = async () => {
    if (generating) return
    setGenerating(true)
    try {
      const result = await generateTodayTasks({ settings })
      toast(result.summary || `排了 ${result.tasks.length} 件事。`, 'success')
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '这次没排出来，再试一次。', kind: 'error' })
    } finally {
      setGenerating(false)
    }
  }

  const claim = async () => {
    if (claiming) return
    setClaiming(true)
    try {
      await claimDailySupply()
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '补给箱没打开。', kind: 'error' })
    } finally {
      setClaiming(false)
    }
  }

  const quickActions = [
    { key: 'ask', label: '问小灯', sub: '答疑 / 讲解', icon: MessageSquare, action: () => openChat(settings.defaultChatMode || 'guide') },
    { key: 'grade', label: '拍作业', sub: '自动批改', icon: ImageIcon, action: () => openChat('grade') },
    { key: 'exercise', label: '出题', sub: 'AI / OJ 题', icon: Target, action: () => navigate('/exercises?new=1') },
    { key: 'translate', label: '翻译', sub: '文本 / 文档', icon: Languages, action: () => navigate('/translate') },
    { key: 'resources', label: '找资料', sub: '联网搜', icon: Search, action: () => navigate('/resources') },
  ]

  return (
    <div className="home page-enter">
      <header className="home-greeting">
        <div>
          <div className="eyebrow mono">{currentFullDate()}</div>
          <h1>{greetingForNow()}，{settings.nickname || '旅行者'}。</h1>
        </div>
        <div className="home-greeting-meta mono">
          <span>{info.level >= 5 ? '夜间频道' : '频道已接通'}</span>
          <span className="home-freq">FM 87.6</span>
        </div>
      </header>

      <section className="hero-card">
        <div className="hero-top">
          <span className="hero-kicker mono">今日电波 · {line.speaker}</span>
          <WaveLines />
        </div>
        <p className="hero-quote">{line.text}</p>
        <div className="hero-bottom">
          <div className="hero-level">
            <div className="hero-level-line">
              <span className="mono">Lv.{info.level}</span>
              <strong>{info.title}</strong>
              <span className="hero-xp mono">{info.currentXp} / {info.levelSpan} XP</span>
            </div>
            <div className="hero-progress"><span style={{ width: `${Math.round(info.progress * 100)}%` }} /></div>
          </div>
          <div className="hero-stats">
            <span><Zap size={14} /> {settings.xp} 电波值</span>
            <span>连续 {daily?.streak ?? 0} 天</span>
            <span>今日 {todayDone}/{todayTotal || 0}</span>
          </div>
        </div>
      </section>

      <section className="quick-actions" aria-label="快捷入口">
        {quickActions.map((item) => {
          const Icon = item.icon
          const busy = creating && ((item.key === 'ask' && creating === 'ask') || (item.key === 'grade' && creating === 'grade'))
          return (
            <button key={item.key} type="button" className="quick-action" onClick={item.action} disabled={!!busy}>
              <span className="quick-icon"><Icon size={20} strokeWidth={1.7} /></span>
              <span className="quick-text">
                <strong>{busy ? '正在接通……' : item.label}</strong>
                <em>{item.sub}</em>
              </span>
              <ArrowRight size={15} className="quick-arrow" />
            </button>
          )
        })}
      </section>

      <section className="home-block">
        <SectionHead
          eyebrow="TODAY"
          title="今日任务"
          sub={todayTotal ? `做完 ${tasks?.todayTasks.filter((t) => t.status === 'done').length || 0} / ${todayTotal} 件。做完一件，算一件。` : undefined}
          action={(
            <div className="head-actions">
              <Button variant="ghost" size="sm" icon={<Sparkles size={14} />} onClick={arrangeToday} loading={generating}>让电台安排</Button>
              <Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>加一条</Button>
            </div>
          )}
        />
        {tasks?.overdue && tasks.overdue.length > 0 && (
          <div className="overdue-block">
            <div className="overdue-title mono">欠着的 · {tasks.overdue.length}</div>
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
              illustration={<RadioMascot size={130} />}
              title={STATES.home.noTasks.title}
              text={STATES.home.noTasks.text}
              action={(
                <div className="empty-actions">
                  <Button size="sm" icon={<Sparkles size={14} />} onClick={arrangeToday} loading={generating}>让电台排今天</Button>
                  <Button size="sm" variant="outline" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>{STATES.home.noTasks.action}</Button>
                </div>
              )}
            />
          </Card>
        )}
      </section>

      {planData ? (
        <section className="home-block">
          <article className="plan-brief card">
            <div className="plan-brief-top">
              <div>
                <div className="eyebrow mono">当前主线 · {planData.phase?.title || '进行中'}</div>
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
              <span className="muted small">完成 {planData.done} / {planData.total} 个任务 · 每天约 {planData.plan.minutesPerDay} 分钟</span>
              <Button variant="ghost" size="sm" onClick={() => navigate('/plan')}>看整条路 <ChevronRight size={14} /></Button>
            </div>
          </article>
        </section>
      ) : (
        <section className="home-block">
          <article className="plan-cta card">
            <div>
              <div className="eyebrow mono">主线任务</div>
              <h2>{STATES.home.noPlan.title}</h2>
              <p>{STATES.home.noPlan.text}</p>
            </div>
            <Button onClick={() => navigate('/plan')} icon={<Target size={15} />}>{STATES.home.noPlan.action}</Button>
          </article>
        </section>
      )}

      {events && events.length > 0 && (
        <section className="home-block">
          <SectionHead
            eyebrow="SCHEDULE"
            title="今天的固定安排"
            action={<Button variant="ghost" size="sm" onClick={() => navigate('/schedule')}>看日程 <ChevronRight size={14} /></Button>}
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
          <SectionHead
            eyebrow="EARTH ONLINE"
            title={<span className="daily-title"><Gift size={18} /> {STATES.daily.questTitle}</span>}
            sub={STATES.daily.questSubtitle}
          />
          <Card className="daily-card">
            <div className="daily-quests">
              {daily.quests.map((quest, i) => (
                <div key={quest.id} className={`daily-quest ${quest.done ? 'is-done' : ''}`}>
                  <button
                    type="button"
                    className="daily-check"
                    onClick={() => {
                      if (quest.id === 'focus') navigate('/focus')
                      else if (quest.id === 'output') navigate('/chat')
                      else if (quest.id === 'task') {
                        document.querySelector('.task-list')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                      }
                    }}
                    aria-label={quest.title}
                  >
                    {quest.done ? <Check size={15} /> : <Circle size={15} />}
                  </button>
                  <div className="daily-quest-text">
                    <strong>{quest.title}</strong>
                    <span>{quest.description}</span>
                  </div>
                  <span className="daily-progress mono">
                    {quest.id === 'focus' ? `${Math.min(quest.progress, quest.target)}/${quest.target} 分` : `${quest.progress}/${quest.target}`}
                  </span>
                </div>
              ))}
            </div>
            <div className="daily-foot">
              {daily.claimed ? (
                <div className="daily-claimed">
                  <span className="daily-claimed-icon">{daily.item ? <SupplyGlyph icon={daily.item.icon} size={20} /> : <Gift size={20} />}</span>
                  <div>
                    <strong>今天领过了：{daily.item?.name || '补给'}</strong>
                    <span>{STATES.daily.allDoneClaimedLine}</span>
                  </div>
                </div>
              ) : daily.allDone ? (
                <div className="daily-ready">
                  <div>
                    <strong>{STATES.daily.allDoneLine}</strong>
                    <span>{STATES.daily.supplyBoxLine}</span>
                  </div>
                  <Button onClick={claim} loading={claiming} icon={<Gift size={15} />}>{STATES.daily.claimButton}</Button>
                </div>
              ) : (
                <div className="daily-locked">
                  <div>
                    <strong>{STATES.daily.supplyLockedLine}</strong>
                    <span>{STATES.daily.challengeTitle}：{daily.challenge}</span>
                  </div>
                  <span className="tag">{STATES.daily.challengeHint}</span>
                </div>
              )}
            </div>
            <div className="daily-collection mono">
              <span>补给收藏 {daily.collection.length} / {SUPPLY_ITEMS.length}</span>
              <span>连续 {daily.streak} 天</span>
            </div>
          </Card>
        </section>
      )}

      <section className="home-block">
        <Card className="focus-strip">
          <div className="focus-strip-text">
            <div className="eyebrow mono">FOCUS RADIO</div>
            <h2>把手机扣过去，坐一会儿。</h2>
            <p>二十五分钟。走神了按一下“走神了”，不用从头再来。</p>
          </div>
          <Button onClick={() => navigate('/focus')} icon={<Focus size={16} />}>开专注</Button>
        </Card>
      </section>

      <div className="home-hint">
        <span className="mono">小提示</span>
        <p>{hint}</p>
      </div>

      <TaskAddModal open={addOpen} onClose={() => setAddOpen(false)} defaultDate={today} />
    </div>
  )
}
