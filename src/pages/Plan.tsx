import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Archive,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleDashed,
  Clock,
  ExternalLink,
  MinusCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import { activePlan } from '../lib/context'
import {
  archivePlan,
  continuePlan,
  generatePlan,
  planProgress,
  type PlanProgressStage,
} from '../lib/plans'
import { setConversationMode } from '../lib/chat'
import { formatCN, relativeDayLabel, todayStr, addDays } from '../lib/dates'
import { pickByKey } from '../lib/pick'
import { VOICE, type VoiceLine } from '../data/content'
import { toast } from '../lib/bus'
import { Markdown } from '../components/Markdown'
import { RadioMascot } from '../components/Mascot'
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  ProgressBar,
  Spinner,
} from '../components/ui'
import type { Plan, PlanDay, PlanPhase, StudyTask } from '../lib/types'

const GOAL_PRESETS = [
  '两周把 C++ 基础和 STL 打牢',
  '把 CS61A 前两章学完，能写小项目',
  '两周刷完洛谷二分题单',
  '写完一部 galgame 的序章',
  '系统读一遍《存在与时间》导论',
  '每天一小时，把线性代数过一遍',
]

const LEVEL_OPTIONS = [
  { value: '零基础，从最基础的开始', label: '零基础' },
  { value: '学过一点，需要系统梳理', label: '学过一点' },
  { value: '有基础，主要靠练习和项目', label: '有基础' },
]

const MINUTE_OPTIONS = [60, 120, 180, 240, 360]
const DAY_OPTIONS = [7, 14]

function stageLabel(stage: PlanProgressStage | null, mode: 'new' | 'continue'): string {
  if (mode === 'continue') {
    if (stage === 'searching') return '正在翻资料……'
    if (stage === 'saving') return '正在把新一程写进日程……'
    return '正在排下一程……'
  }
  if (stage === 'searching') return '正在找配套资料……'
  if (stage === 'saving') return '正在写成可打卡任务……'
  return '正在把目标拆成每天……'
}

function pickVoice(lines: VoiceLine[], key: string): VoiceLine {
  return pickByKey(lines, key)
}

function PlanTaskRow({ task, onCheckin }: { task: StudyTask; onCheckin: (id: string) => void }) {
  const done = task.status === 'done'
  const partial = task.status === 'partial'
  const skipped = task.status === 'skipped'
  return (
    <div className={clsx('plan-task-row', done && 'is-done', partial && 'is-partial', skipped && 'is-skipped')}>
      <button type="button" className="plan-task-check" onClick={() => onCheckin(task.id)} aria-label="打卡">
        {done ? <CheckCircle2 size={18} /> : partial ? <CircleDashed size={18} /> : skipped ? <MinusCircle size={18} /> : <Circle size={18} />}
      </button>
      <div className="plan-task-main">
        <div className="plan-task-title">{task.title}</div>
        <div className="plan-task-meta">
          <span><Clock size={12} />{task.minutes} 分钟</span>
          <span><Zap size={12} />{task.xp}</span>
          <span className="plan-task-accept">{task.acceptance}</span>
        </div>
      </div>
    </div>
  )
}

function PlanDayBlock({ day, tasks, onCheckin, defaultOpen }: { day: PlanDay; tasks: StudyTask[]; onCheckin: (id: string) => void; defaultOpen: boolean }) {
  const done = tasks.filter((t) => t.status === 'done' || t.status === 'partial').length
  return (
    <details className="plan-day" open={defaultOpen}>
      <summary>
        <div className="plan-day-date">
          <span className="mono">{day.date.slice(5)}</span>
          <strong>{relativeDayLabel(day.date)} · {weekdayFromDate(day.date)}</strong>
        </div>
        <div className="plan-day-focus">{day.focus}</div>
        <div className="plan-day-count mono">{tasks.length ? `${done}/${tasks.length}` : `${day.tasks.length} 件`}</div>
        <ChevronRight size={15} className="plan-day-chevron" />
      </summary>
      <div className="plan-day-tasks">
        {tasks.length > 0 ? tasks.map((task) => (
          <PlanTaskRow key={task.id} task={task} onCheckin={onCheckin} />
        )) : day.tasks.map((t, i) => (
          <div key={i} className="plan-task-row is-virtual">
            <span className="plan-task-check"><Circle size={18} /></span>
            <div className="plan-task-main">
              <div className="plan-task-title">{t.title}</div>
              <div className="plan-task-meta"><span><Clock size={12} />{t.minutes} 分钟</span><span className="plan-task-accept">{t.acceptance}</span></div>
            </div>
          </div>
        ))}
      </div>
    </details>
  )
}

function weekdayFromDate(date: string): string {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(`${date}T00:00:00`).getDay()]
}

export function PlanPage() {
  const navigate = useNavigate()
  const { settings, openCheckin, runAdaptation, adapting, pushToast } = useApp()
  const today = todayStr()
  const data = useLiveQuery(async () => {
    const plans = await db.plans.orderBy('createdAt').reverse().toArray()
    const active = plans.find((p) => p.status === 'active') || null
    const tasks = active ? await db.tasks.where('planId').equals(active.id).toArray() : []
    return { plans, active, tasks }
  }, [])
  const [creating, setCreating] = useState(false)
  const [goal, setGoal] = useState('')
  const [days, setDays] = useState(settings.daysPerPlan || 14)
  const [minutes, setMinutes] = useState(settings.dailyMinutes || 240)
  const [level, setLevel] = useState(LEVEL_OPTIONS[1].value)
  const [generating, setGenerating] = useState(false)
  const [stage, setStage] = useState<PlanProgressStage | null>(null)
  const [genMode, setGenMode] = useState<'new' | 'continue'>('new')
  const [genError, setGenError] = useState('')
  const [continueOpen, setContinueOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [busyArchive, setBusyArchive] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (data && !data.active) setCreating(true)
  }, [data?.active?.id])

  const plan = data?.active || null
  const tasks = data?.tasks || []
  const historyPlans = (data?.plans || []).filter((p) => p.id !== plan?.id).slice(0, 6)

  const progress = useMemo(() => {
    const total = tasks.length
    const done = tasks.filter((t) => t.status === 'done').length
    const partial = tasks.filter((t) => t.status === 'partial').length
    const percent = total ? Math.round(((done + partial * 0.5) / total) * 100) : 0
    return { total, done, partial, percent }
  }, [tasks])

  const futureDays = plan ? plan.daysPlan.filter((d) => d.date > today) : []
  const currentDay = plan ? plan.daysPlan.find((d) => d.date >= today) || plan.daysPlan.at(-1) : undefined
  const currentPhase = currentDay?.phase ?? 0
  const tasksByDate = useMemo(() => {
    const map = new Map<string, StudyTask[]>()
    for (const t of tasks) {
      const list = map.get(t.date) || []
      list.push(t)
      map.set(t.date, list)
    }
    return map
  }, [tasks])
  const phaseProgress = useMemo(() => {
    return (plan?.phases || []).map((phase, index) => {
      const rows = tasks.filter((t) => t.planPhase === index)
      const done = rows.filter((t) => t.status === 'done' || t.status === 'partial').length
      return { total: rows.length, done }
    })
  }, [plan, tasks])

  const resetForm = () => {
    setGoal('')
    setDays(settings.daysPerPlan || 14)
    setMinutes(settings.dailyMinutes || 240)
    setLevel(LEVEL_OPTIONS[1].value)
    setGenError('')
  }

  const generate = async () => {
    if (generating) return
    if (!goal.trim()) {
      setGenError('先写一句你想学什么，或者想做出什么。')
      return
    }
    setGenerating(true)
    setGenMode('new')
    setStage('searching')
    setGenError('')
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const created = await generatePlan({
        goal: goal.trim(),
        days,
        minutesPerDay: minutes,
        level,
        settings,
        signal: controller.signal,
        onProgress: (s) => setStage(s),
      })
      toast(`排好了：《${created.title}》。`, 'success')
      resetForm()
      setCreating(false)
    } catch (err) {
      if (controller.signal.aborted) {
        toast('取消了。', 'info')
      } else {
        const msg = err instanceof Error ? err.message : '这次没排出来，再试一次。'
        setGenError(msg)
        pushToast({ text: msg, kind: 'error', duration: 6000 })
      }
    } finally {
      abortRef.current = null
      setGenerating(false)
      setStage(null)
    }
  }

  const cancelGenerate = () => {
    abortRef.current?.abort()
  }

  const regenerate = async () => {
    if (!plan || generating) return
    setContinueOpen(false)
    setGenerating(true)
    setGenMode('continue')
    setStage('searching')
    setGenError('')
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const created = await continuePlan(plan, settings, (s) => setStage(s))
      toast(`下一程排好了：《${created.title}》。`, 'success')
      setCreating(false)
    } catch (err) {
      if (controller.signal.aborted) {
        toast('取消了。', 'info')
      } else {
        pushToast({ text: err instanceof Error ? err.message : '这一程没排出来，再试一次。', kind: 'error', duration: 6000 })
      }
    } finally {
      abortRef.current = null
      setGenerating(false)
      setStage(null)
    }
  }

  const adjustByCheckins = async () => {
    if (!plan) return
    if (futureDays.length === 0) {
      pushToast({ text: '这条规划已经到最后一天了，点“再排一程”吧。', kind: 'info' })
      return
    }
    await runAdaptation({
      plan,
      trigger: 'manual',
      reason: '用户手动要求：根据最近的打卡结果，把明天及以后排得更可行。',
    })
  }

  const archive = async () => {
    if (!plan) return
    setBusyArchive(true)
    try {
      await archivePlan(plan.id)
      toast('把这程收起来了。已完成的任务和笔记都还在。', 'success')
      setArchiveOpen(false)
      setCreating(true)
      resetForm()
    } finally {
      setBusyArchive(false)
    }
  }

  if (data === undefined) {
    return (
      <div className="page-enter">
        <div className="page-loading"><Spinner label="正在翻出你的规划……" /></div>
      </div>
    )
  }

  return (
    <div className="plan-page page-enter">
      <PageHeader
        eyebrow="ROADMAP"
        title="学习规划"
        sub="不是写一份漂亮大纲。是每天打开就知道做什么、做到什么算完。"
        action={plan && !creating
          ? <Button variant="outline" icon={<Sparkles size={15} />} onClick={() => { resetForm(); setCreating(true) }}>新排一程</Button>
          : undefined}
      />

      {generating && (
        <Card className="plan-generating">
          <div className="plan-generating-art"><RadioMascot size={170} /></div>
          <div className="eyebrow mono">{genMode === 'continue' ? 'NEXT SESSION' : 'TUNING THE SIGNAL'}</div>
          <h2>{stageLabel(stage, genMode)}</h2>
          <p>{pickVoice(VOICE.loading, `plan-${genMode}-${stage || 'x'}`).text}</p>
          <div className="plan-stage-list">
            {(['searching', 'drafting', 'saving'] as PlanProgressStage[]).map((s, i) => {
              const order = ['searching', 'drafting', 'saving']
              const currentIdx = stage ? order.indexOf(stage) : 0
              return (
                <div key={s} className={clsx('plan-stage', i <= currentIdx && 'is-on')}>
                  <span className="mono">{String(i + 1).padStart(2, '0')}</span>
                  <span>{s === 'searching' ? '找配套资料' : s === 'drafting' ? '拆成每天的任务' : '写成可打卡的验收标准'}</span>
                  {i < currentIdx && <Check size={14} />}
                  {i === currentIdx && <span className="signal-bars" aria-hidden="true"><i /><i /><i /></span>}
                </div>
              )
            })}
          </div>
          <Button variant="ghost" size="sm" onClick={cancelGenerate}>取消</Button>
        </Card>
      )}

      {!generating && (!plan || creating) && (
        <div className="plan-builder">
          {plan && creating && (
            <div className="plan-warning">
              <button type="button" className="text-link" onClick={() => { setCreating(false); setGenError('') }}>
                <ChevronLeft size={14} /> 回到当前规划
              </button>
              <p>新排一程会归档当前规划。已完成的任务、笔记和打卡都保留，未开始的旧任务会清掉。</p>
            </div>
          )}
          <Card className="plan-form-card">
            <div className="plan-form-head">
              <div className="eyebrow mono">NEW ROUTE</div>
              <h2>你想学什么，或者想做出什么？</h2>
              <p>写具体一点。比如“两周把 C++ 指针和 STL 基础打牢”，比“学编程”好排得多。</p>
            </div>
            <div className="form-stack">
              <label className="field">
                <span className="field-label">目标</span>
                <textarea
                  className="textarea textarea-lg"
                  rows={3}
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="例：14 天把 CS61A 前两章学完，能独立写一个带递归的小项目。"
                  maxLength={500}
                />
              </label>
              <div className="goal-presets">
                {GOAL_PRESETS.map((preset) => (
                  <button key={preset} type="button" className="chip" onClick={() => setGoal(preset)}>{preset}</button>
                ))}
              </div>
              <div className="form-grid-3">
                <div className="field">
                  <span className="field-label">周期</span>
                  <div className="chip-row">
                    {DAY_OPTIONS.map((d) => (
                      <button key={d} type="button" className={`chip ${days === d ? 'is-active' : ''}`} onClick={() => setDays(d)}>{d} 天</button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span className="field-label">每天大约</span>
                  <div className="chip-row">
                    {MINUTE_OPTIONS.map((m) => (
                      <button key={m} type="button" className={`chip ${minutes === m ? 'is-active' : ''}`} onClick={() => setMinutes(m)}>{m >= 60 ? `${m / 60} 小时` : `${m} 分`}</button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span className="field-label">现在的位置</span>
                  <div className="chip-row">
                    {LEVEL_OPTIONS.map((l) => (
                      <button key={l.value} type="button" className={`chip ${level === l.value ? 'is-active' : ''}`} onClick={() => setLevel(l.value)}>{l.label}</button>
                    ))}
                  </div>
                </div>
              </div>
              {genError && <div className="error-box"><strong>这次没排成。</strong><p>{genError}</p></div>}
              <div className="plan-form-foot">
                <p className="muted small">会先联网找资料，再按天排任务和验收标准。大概半分钟。排完自动同步到日程。</p>
                <Button size="lg" onClick={generate} loading={generating} icon={<Target size={16} />}>开始排课</Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {!generating && plan && !creating && (
        <>
          <Card className="plan-hero">
            <div className="plan-hero-top">
              <div>
                <div className="eyebrow mono">ACTIVE ROUTE · {plan.days} 天</div>
                <h2>{plan.title}</h2>
                <p className="plan-goal">{plan.goal}</p>
                <p className="plan-summary">{plan.summary}</p>
              </div>
              <div className="plan-progress-ring" aria-label={`总进度 ${progress.percent}%`}>
                <span className="mono">{progress.percent}%</span>
                <em>总进度</em>
              </div>
            </div>
            <ProgressBar value={progress.percent} />
            <div className="plan-stats">
              <span><CalendarDays size={14} /> {formatCN(plan.startDate, false)} – {formatCN(plan.endDate, false)}</span>
              <span><Clock size={14} /> 每天约 {plan.minutesPerDay} 分钟</span>
              <span><CheckCircle2 size={14} /> 完成 {progress.done} / {progress.total} 件{progress.partial ? ` · 半件 ${progress.partial}` : ''}</span>
              <span><Zap size={14} /> {plan.level}</span>
            </div>
            <div className="plan-hero-actions">
              <Button variant="outline" icon={<RefreshCw size={15} />} onClick={adjustByCheckins} loading={adapting} disabled={futureDays.length === 0}>
                根据打卡调整
              </Button>
              <Button variant="outline" icon={<RotateCcw size={15} />} onClick={() => setContinueOpen(true)} loading={generating && genMode === 'continue'}>
                再排一程
              </Button>
              <span className="grow" />
              <Button variant="ghost" icon={<Archive size={15} />} onClick={() => setArchiveOpen(true)}>收起来</Button>
            </div>
            {futureDays.length === 0 && (
              <p className="plan-end-note">这条规划已经走到最后一天了。想继续，就“再排一程”；想结束，就“收起来”。</p>
            )}
          </Card>

          {plan.checkpoints.length > 0 && (
            <section className="plan-section">
              <div className="section-head">
                <div>
                  <div className="eyebrow mono">CHECKPOINTS</div>
                  <h2 className="section-title">验收点</h2>
                  <p className="section-sub">到了这天，回头看看有没有真的做到。没做到也没关系，调整就行。</p>
                </div>
              </div>
              <Card className="checkpoint-card">
                {plan.checkpoints.map((cp) => {
                  const status = cp.date < today ? 'past' : cp.date === today ? 'today' : 'future'
                  return (
                    <div key={`${cp.date}-${cp.criteria}`} className={`checkpoint-row is-${status}`}>
                      <span className="checkpoint-dot" aria-hidden="true">{status === 'past' ? <Check size={12} /> : null}</span>
                      <div className="checkpoint-date mono">{formatCN(cp.date)}</div>
                      <div className="checkpoint-criteria">{cp.criteria}</div>
                      <span className="checkpoint-state mono">{status === 'past' ? '已过' : status === 'today' ? '今天' : '待验收'}</span>
                    </div>
                  )
                })}
              </Card>
            </section>
          )}

          <section className="plan-section">
            <div className="section-head">
              <div>
                <div className="eyebrow mono">THE ROUTE</div>
                <h2 className="section-title">阶段与每日安排</h2>
                <p className="section-sub">当前阶段已展开。点某一天，能看到那天的任务和验收标准。</p>
              </div>
            </div>
            <div className="phases">
              {plan.phases.map((phase, phaseIndex) => {
                const daysInPhase = plan.daysPlan.filter((d) => d.phase === phaseIndex)
                const pp = phaseProgress[phaseIndex] || { done: 0, total: 0 }
                return (
                  <details key={`${phase.title}-${phaseIndex}`} className="phase-card" open={phaseIndex === currentPhase}>
                    <summary>
                      <div className="phase-index mono">{String(phaseIndex + 1).padStart(2, '0')}</div>
                      <div className="phase-summary-main">
                        <h3>{phase.title}</h3>
                        <p>{phase.goal}</p>
                      </div>
                      <div className="phase-meta mono">
                        {daysInPhase.length} 天{pp.total ? ` · ${pp.done}/${pp.total}` : ''}
                      </div>
                      <ChevronRight size={17} className="phase-chevron" />
                    </summary>
                    <div className="phase-body">
                      {phase.outcomes.length > 0 && (
                        <div className="phase-outcomes">
                          <div className="eyebrow mono">这一阶段结束时，你应该能</div>
                          <ul>
                            {phase.outcomes.map((o) => <li key={o}>{o}</li>)}
                          </ul>
                        </div>
                      )}
                      {phase.resources.length > 0 && (
                        <div className="phase-resources">
                          <div className="eyebrow mono">配套资料</div>
                          <div className="resource-grid">
                            {phase.resources.map((r, i) => (
                              <div key={`${r.title}-${i}`} className="resource-card">
                                <div className="resource-top">
                                  <span className="tag">{r.type || '资料'}</span>
                                  {r.url && (
                                    <a href={r.url} target="_blank" rel="noreferrer noopener" className="resource-link" aria-label={`打开 ${r.title}`}>
                                      <ExternalLink size={14} />
                                    </a>
                                  )}
                                </div>
                                {r.url ? (
                                  <a href={r.url} target="_blank" rel="noreferrer noopener" className="resource-title">{r.title}</a>
                                ) : (
                                  <span className="resource-title">{r.title}</span>
                                )}
                                {r.note && <p>{r.note}</p>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="phase-days">
                        <div className="eyebrow mono">每日安排</div>
                        {daysInPhase.map((day) => (
                          <PlanDayBlock
                            key={day.date}
                            day={day}
                            tasks={tasksByDate.get(day.date) || []}
                            onCheckin={openCheckin}
                            defaultOpen={day.date === today || day.date === addDays(today, 1) || (currentDay?.date === day.date)}
                          />
                        ))}
                      </div>
                    </div>
                  </details>
                )
              })}
            </div>
          </section>

          {historyPlans.length > 0 && (
            <details className="plan-history">
              <summary><Archive size={15} /> 以前的规划（{historyPlans.length}）</summary>
              <div className="plan-history-list">
                {historyPlans.map((p) => (
                  <div key={p.id} className="plan-history-row">
                    <div>
                      <strong>{p.title}</strong>
                      <span className="mono">{formatCN(p.startDate, false)} – {formatCN(p.endDate, false)} · {p.status === 'completed' ? '已完成' : '已归档'}</span>
                    </div>
                    <span className="muted small">{p.goal}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}

      <ConfirmDialog
        open={continueOpen}
        title="再排一程？"
        text="当前规划会归档。今天起按新排的一程走；已经做完的任务、笔记和打卡都保留。"
        confirmLabel="排下一程"
        cancelLabel="先不排"
        loading={generating && genMode === 'continue'}
        onConfirm={() => void regenerate()}
        onCancel={() => setContinueOpen(false)}
      />
      <ConfirmDialog
        open={archiveOpen}
        title="把这程收起来？"
        text="规划会归档，未开始的旧任务会从日程里拿掉。已完成的任务、笔记、复习卡都还在。"
        confirmLabel="收起来"
        cancelLabel="再想想"
        danger
        loading={busyArchive}
        onConfirm={() => void archive()}
        onCancel={() => setArchiveOpen(false)}
      />
    </div>
  )
}
