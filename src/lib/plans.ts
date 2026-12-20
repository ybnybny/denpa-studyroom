import { db, getSettings, uid } from './db'
import { addDays, todayStr, validDateStr } from './dates'
import { callStructuredTool, searchWeb, type ApiMessage, type ToolSpec } from './ai'
import { PLAN_SYSTEM, ADAPT_SYSTEM } from './prompts'
import { CANONICAL_RESOURCES } from '../data/content'
import { awardXp, checkAchievements } from './progression'
import { computeTaskXp } from './actions'
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  clamp,
  cleanText,
  normalizeTaskKind,
  safeUrl,
  uniqueStrings,
} from './validate'
import type {
  AdaptationLog,
  AppSettings,
  Checkpoint,
  Plan,
  PlanDay,
  PlanPhase,
  PlanResource,
  PlanTaskSpec,
  StudyTask,
  TaskKind,
} from './types'

export type PlanProgressStage = 'searching' | 'drafting' | 'saving'

export class PlanError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'PlanError'
    this.code = code
  }
}

export const PLAN_TOOL: ToolSpec = {
  name: 'submit_plan',
  description: 'Save the full day-by-day study plan. Must cover every day from 1 to N.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      subject: { type: 'string' },
      summary: { type: 'string' },
      phases: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            goal: { type: 'string' },
            outcomes: { type: 'array', items: { type: 'string' } },
            resources: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  url: { type: 'string' },
                  type: { type: 'string' },
                  note: { type: 'string' },
                },
                required: ['title', 'type', 'note'],
              },
            },
          },
          required: ['title', 'goal', 'outcomes', 'resources'],
        },
      },
      days: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            day: { type: 'integer' },
            phase: { type: 'integer' },
            focus: { type: 'string' },
            tasks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  minutes: { type: 'integer' },
                  acceptance: { type: 'string' },
                  kind: { type: 'string', enum: ['learn', 'practice', 'review', 'project', 'read', 'write', 'exercise', 'custom'] },
                },
                required: ['title', 'minutes', 'acceptance', 'kind'],
              },
            },
          },
          required: ['day', 'phase', 'focus', 'tasks'],
        },
      },
      checkpoints: {
        type: 'array',
        items: {
          type: 'object',
          properties: { day: { type: 'integer' }, criteria: { type: 'string' } },
          required: ['day', 'criteria'],
        },
      },
    },
    required: ['title', 'subject', 'summary', 'phases', 'days', 'checkpoints'],
  },
}

export const ADAPT_TOOL: ToolSpec = {
  name: 'submit_adaptation',
  description: 'Save the revised tasks for every future date of the plan.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      adjustments: { type: 'array', items: { type: 'string' } },
      days: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            date: { type: 'string' },
            focus: { type: 'string' },
            tasks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  minutes: { type: 'integer' },
                  acceptance: { type: 'string' },
                  kind: { type: 'string', enum: ['learn', 'practice', 'review', 'project', 'read', 'write', 'exercise', 'custom'] },
                },
                required: ['title', 'minutes', 'acceptance', 'kind'],
              },
            },
          },
          required: ['date', 'focus', 'tasks'],
        },
      },
      checkpoints: {
        type: 'array',
        items: {
          type: 'object',
          properties: { date: { type: 'string' }, criteria: { type: 'string' } },
          required: ['date', 'criteria'],
        },
      },
    },
    required: ['summary', 'adjustments', 'days', 'checkpoints'],
  },
}

interface RawPlanTask {
  title: string
  minutes: number
  acceptance: string
  kind: TaskKind
}

interface RawPlanDay {
  day: number
  phase: number
  focus: string
  tasks: RawPlanTask[]
}

interface RawPlan {
  title: string
  subject: string
  summary: string
  phases: PlanPhase[]
  days: RawPlanDay[]
  checkpoints: { day: number; criteria: string }[]
}

function parseTaskSpec(raw: unknown): PlanTaskSpec | null {
  const obj = asRecord(raw)
  const title = cleanText(obj.title, 80)
  if (!title) return null
  const minutes = clamp(Math.round(asNumber(obj.minutes, 30)), 5, 240)
  const acceptance = cleanText(obj.acceptance, 160) || '完成这项任务，并写下一句话总结。'
  return { title, minutes, acceptance, kind: normalizeTaskKind(obj.kind) }
}

function parsePhases(raw: unknown): PlanPhase[] {
  const phases: PlanPhase[] = []
  for (const p of asArray(raw).slice(0, 5)) {
    const obj = asRecord(p)
    const title = cleanText(obj.title, 80)
    if (!title) continue
    const resources: PlanResource[] = []
    for (const r of asArray(obj.resources).slice(0, 5)) {
      const ro = asRecord(r)
      const rtitle = cleanText(ro.title, 120)
      if (!rtitle) continue
      const url = safeUrl(ro.url)
      resources.push({
        title: rtitle,
        url,
        type: cleanText(ro.type, 20) || '资料',
        note: cleanText(ro.note, 220) || '按自己的节奏看。',
      })
    }
    phases.push({
      title,
      goal: cleanText(obj.goal, 220) || `完成「${title}」这一阶段。`,
      outcomes: uniqueStrings(obj.outcomes, 5, 160),
      resources,
    })
  }
  if (phases.length === 0) {
    phases.push({ title: '主线', goal: '按计划推进。', outcomes: [], resources: [] })
  }
  return phases
}

function parseRawPlan(raw: unknown, totalDays: number): RawPlan {
  const obj = asRecord(raw)
  const title = cleanText(obj.title, 80)
  if (!title) throw new PlanError('BAD_PLAN', '计划没有标题。')
  const phases = parsePhases(obj.phases)
  const dayMap = new Map<number, RawPlanDay>()
  for (const d of asArray(obj.days)) {
    const dobj = asRecord(d)
    const day = Math.round(asNumber(dobj.day, 0))
    if (day < 1 || day > totalDays) continue
    const tasks: RawPlanTask[] = []
    for (const t of asArray(dobj.tasks).slice(0, 6)) {
      const task = parseTaskSpec(t)
      if (task) tasks.push(task)
    }
    if (tasks.length === 0) {
      tasks.push({
        title: '回顾今天的内容',
        minutes: 20,
        acceptance: '写下 3 条收获和 1 个还没懂的点。',
        kind: 'review',
      })
    }
    const phaseRaw = Math.round(asNumber(dobj.phase, 1))
    dayMap.set(day, {
      day,
      phase: clamp(phaseRaw, 1, phases.length),
      focus: cleanText(dobj.focus, 100) || `第 ${day} 天`,
      tasks,
    })
  }
  const missing: number[] = []
  for (let i = 1; i <= totalDays; i++) if (!dayMap.has(i)) missing.push(i)
  if (missing.length > 0) {
    throw new PlanError('MISSING_DAYS', `计划缺少第 ${missing.join('、')} 天。`)
  }
  const checkpoints: { day: number; criteria: string }[] = []
  for (const c of asArray(obj.checkpoints).slice(0, 8)) {
    const co = asRecord(c)
    const day = Math.round(asNumber(co.day, 0))
    const criteria = cleanText(co.criteria, 200)
    if (day >= 1 && day <= totalDays && criteria) checkpoints.push({ day, criteria })
  }
  return {
    title,
    subject: cleanText(obj.subject, 40) || '自习',
    summary: cleanText(obj.summary, 600) || '按阶段推进，每天完成可验收的小任务。',
    phases,
    days: [...dayMap.values()].sort((a, b) => a.day - b.day),
    checkpoints,
  }
}

function contextMaterials(goal: string): string[] {
  const lower = goal.toLowerCase()
  const picks: string[] = []
  const isCs = /(编程|代码|计算机|算法|数据结构|c\+\+|cpp|python|java|javascript|js|前端|后端|机器学习|深度学习|\bai\b|cs\d|leetcode|刷题|操作系统|计算机网络|数据库|linux|git)/i.test(goal + lower)
  const isMath = /(数学|微积分|线代|线性代数|概率|统计|离散|高数|数论|几何|代数|分析|方程|函数)/.test(goal)
  if (isCs) {
    picks.push('https://zh.cppreference.com/w/%E9%A6%96%E9%A1%B5', 'https://oi-wiki.org/', 'https://composingprograms.netlify.app/', 'https://cp-algorithms.com/', 'https://visualgo.net/zh')
  }
  if (isMath) picks.push('https://visualgo.net/zh', 'https://www.bilibili.com/video/BV1ys411472E')
  if (!isCs && !isMath) picks.push('https://oi-wiki.org/')
  return picks
}

function canonicalPreviews(goal: string): string[] {
  const urls = contextMaterials(goal)
  return urls
    .map((url) => CANONICAL_RESOURCES.find((r) => r.url === url))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .map((r) => `- ${r.title} | ${r.url} | ${r.note}`)
}

async function collectMaterials(goal: string, settings: AppSettings): Promise<{ materials: string[]; searched: boolean }> {
  const isCs = /(编程|代码|计算机|算法|数据结构|c\+\+|cpp|python|java|javascript|js|前端|后端|机器学习|深度学习|\bai\b|cs\d|leetcode|刷题|操作系统|计算机网络|数据库|linux|git)/i.test(goal)
  const q1 = `${goal.slice(0, 70)} 自学 教程 资料 推荐`
  const q2 = isCs ? `${goal.slice(0, 60)} 题单 OJ 练习推荐` : `${goal.slice(0, 60)} 练习题 教材 推荐`
  const results: string[] = []
  let searched = false
  try {
    const settled = await Promise.allSettled([
      searchWeb(q1, settings, { maxUses: 1 }),
      searchWeb(q2, settings, { maxUses: 1 }),
    ])
    for (const item of settled) {
      if (item.status !== 'fulfilled') continue
      searched = true
      for (const r of item.value.results.slice(0, 7)) {
        results.push(`- ${r.title} | ${r.url} | ${(r.snippet || '').replace(/\s+/g, ' ').slice(0, 190)}`)
      }
    }
  } catch {
    searched = false
  }
  const seen = new Set<string>()
  const deduped: string[] = []
  for (const line of results) {
    const url = line.split(' | ')[1] || line
    if (seen.has(url)) continue
    seen.add(url)
    deduped.push(line)
    if (deduped.length >= 16) break
  }
  return { materials: deduped, searched }
}

function buildPlanMessages(args: {
  goal: string
  days: number
  minutesPerDay: number
  level: string
  startDate: string
  materials: string[]
  canonical: string[]
  settings: AppSettings
  continuation?: string
}): ApiMessage[] {
  const interests = args.settings.interests?.join('、') || '未填写'
  const lines = [
    `目标：${args.goal}`,
    `开始日期：${args.startDate}（从这天起连续 ${args.days} 天）`,
    `总天数：${args.days} 天`,
    `每天可用时间：约 ${args.minutesPerDay} 分钟`,
    `当前水平：${args.level || '按零基础到进阶安排，前半段补基础，后半段做练习。'}`,
    `用户兴趣方向：${interests}`,
    `用户偏好：讨厌 AI 腔；喜欢具体短句；注意力容易散；想要高强度、可验收的任务；不要问问题。`,
  ]
  if (args.continuation) lines.push(`【续排说明】${args.continuation}`)
  lines.push('', '【网络搜索结果（只可引用这些链接里的 URL）】')
  if (args.materials.length) lines.push(...args.materials)
  else lines.push('（这次搜索没有拿到结果。请优先使用下面的稳定入口，不要编造新链接。）')
  lines.push('', '【稳定入口（可以引用）】', ...args.canonical)
  lines.push('', `请为这 ${args.days} 天排课，调用 submit_plan。day 必须是 1 到 ${args.days}；每天 tasks 2-5 个，总分钟数贴近 ${args.minutesPerDay}。`)
  return [{ role: 'user', content: [{ type: 'text', text: lines.join('\n') }] }]
}

async function requestPlan(args: {
  messages: ApiMessage[]
  settings: AppSettings
  days: number
  signal?: AbortSignal
}): Promise<RawPlan> {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    const messages: ApiMessage[] = [...args.messages]
    if (attempt > 0) {
      messages.push({
        role: 'user',
        content: [{
          type: 'text',
          text: `上一次输出不合格：${lastError instanceof Error ? lastError.message : '格式错误'}。请重新调用 submit_plan，务必包含第 1 到第 ${args.days} 天的完整 days，phase 从 1 开始，每天至少 1 个任务。不要输出别的。`,
        }],
      })
    }
    try {
      const result = await callStructuredTool({
        settings: args.settings,
        system: PLAN_SYSTEM,
        messages,
        tool: PLAN_TOOL,
        toolName: 'submit_plan',
        thinking: 'high',
        maxTokens: 16000,
        signal: args.signal,
      })
      return parseRawPlan(result.data, args.days)
    } catch (err) {
      lastError = err
      if (args.signal?.aborted) throw err
      if (err instanceof PlanError) continue
      // Network/auth/quota errors are already friendly; do not burn another call on them.
      throw err
    }
  }
  if (lastError instanceof PlanError) {
    throw new PlanError('BAD_PLAN', `这次排出来的计划不完整（${lastError.message}），再试一次。`)
  }
  throw lastError
}

function materializeTasks(plan: Plan): StudyTask[] {
  const now = Date.now()
  const tasks: StudyTask[] = []
  for (const day of plan.daysPlan) {
    if (day.date < todayStr()) continue
    day.tasks.forEach((spec, index) => {
      tasks.push({
        id: uid('task'),
        title: spec.title,
        detail: day.focus,
        acceptance: spec.acceptance,
        date: day.date,
        minutes: spec.minutes,
        kind: spec.kind,
        status: 'todo',
        xp: computeTaskXp(spec.minutes),
        planId: plan.id,
        planPhase: day.phase,
        source: 'plan',
        createdAt: now + index,
        updatedAt: now + index,
      })
    })
  }
  return tasks
}

export async function generatePlan(input: {
  goal: string
  days?: number
  minutesPerDay?: number
  level?: string
  continuation?: string
  settings?: AppSettings
  signal?: AbortSignal
  onProgress?: (stage: PlanProgressStage) => void
}): Promise<Plan> {
  const settings = input.settings ?? await getSettings()
  const goal = cleanText(input.goal, 800)
  if (!goal) throw new PlanError('BAD_GOAL', '先告诉我你想学什么，或者想做出什么。')
  const days = clamp(Math.round(input.days ?? settings.daysPerPlan ?? 14), 3, 14)
  const minutesPerDay = clamp(Math.round(input.minutesPerDay ?? settings.dailyMinutes ?? 240), 30, 720)
  const startDate = todayStr()
  const endDate = addDays(startDate, days - 1)
  input.onProgress?.('searching')
  const { materials } = await collectMaterials(goal, settings)
  input.onProgress?.('drafting')
  const messages = buildPlanMessages({
    goal,
    days,
    minutesPerDay,
    level: input.level || '',
    startDate,
    materials,
    canonical: canonicalPreviews(goal),
    settings,
    continuation: input.continuation,
  })
  const raw = await requestPlan({ messages, settings, days, signal: input.signal })
  input.onProgress?.('saving')
  const now = Date.now()
  const phases: PlanPhase[] = raw.phases.length
    ? raw.phases
    : [{ title: '主线', goal: '按计划推进。', outcomes: [], resources: [] }]
  const daysPlan: PlanDay[] = raw.days.map((day) => ({
    date: addDays(startDate, day.day - 1),
    phase: clamp(day.phase - 1, 0, phases.length - 1),
    focus: day.focus,
    tasks: day.tasks,
  }))
  const checkpoints: Checkpoint[] = raw.checkpoints
    .map((c) => ({ date: addDays(startDate, c.day - 1), criteria: c.criteria }))
    .sort((a, b) => a.date.localeCompare(b.date))
  const plan: Plan = {
    id: uid('plan'),
    title: raw.title.slice(0, 80),
    goal,
    subject: raw.subject,
    summary: raw.summary,
    startDate,
    endDate,
    minutesPerDay,
    days,
    level: input.level || '按实际水平安排',
    status: 'active',
    phases,
    daysPlan,
    checkpoints,
    adaptationLog: [],
    createdAt: now,
    updatedAt: now,
  }
  // Archive older active plans and clear their unstarted future tasks, so the day view stays clean.
  const existingActive = await db.plans.where('status').equals('active').toArray()
  for (const old of existingActive) {
    await db.plans.put({ ...old, status: 'archived', updatedAt: now })
  }
  if (existingActive.length) {
    const oldIds = new Set(existingActive.map((p) => p.id))
    const oldTasks = await db.tasks.toArray()
    const futureTodo = oldTasks.filter((t) => t.planId && oldIds.has(t.planId) && t.status === 'todo' && t.date >= startDate)
    if (futureTodo.length) await db.tasks.bulkDelete(futureTodo.map((t) => t.id))
  }
  await db.plans.put(plan)
  const tasks = materializeTasks(plan)
  if (tasks.length) await db.tasks.bulkPut(tasks)
  await awardXp(20, '生成学习规划')
  await checkAchievements()
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'plans' } }))
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'tasks' } }))
  return plan
}

export async function continuePlan(plan: Plan, settings?: AppSettings, onProgress?: (stage: PlanProgressStage) => void): Promise<Plan> {
  const s = settings ?? await getSettings()
  const past = plan.daysPlan.filter((d) => d.date <= todayStr())
  const completed = past.reduce((n, d) => n + d.tasks.length, 0)
  const continuation = `这是续排：上一程《${plan.title}》已经走到 ${todayStr()}，原目标是「${plan.goal}」。上一程的总结：${plan.summary}。已完成的阶段：${plan.phases.map((p) => p.title).join('、') || '无'}。请接着往下排，不要从零重复已经学过的内容；先花一点时间回顾薄弱点，再进入下一阶段。`
  return generatePlan({
    goal: plan.goal,
    days: clamp(Math.min(7, plan.days), 3, 14),
    minutesPerDay: plan.minutesPerDay,
    level: `已有基础：完成了上一程 ${completed} 个任务。`,
    continuation,
    settings: s,
    onProgress,
  })
}

export async function planProgress(plan: Plan): Promise<{ total: number; done: number; partial: number; percent: number; todayTasks: StudyTask[] }> {
  const tasks = await db.tasks.where('planId').equals(plan.id).toArray()
  const total = tasks.length
  const done = tasks.filter((t) => t.status === 'done').length
  const partial = tasks.filter((t) => t.status === 'partial').length
  const percent = total ? Math.round(((done + partial * 0.5) / total) * 100) : 0
  const today = todayStr()
  return { total, done, partial, percent, todayTasks: tasks.filter((t) => t.date === today) }
}

export interface AdaptationUndo {
  planId: string
  oldFutureDays: PlanDay[]
  oldFutureTasks: StudyTask[]
  createdTaskIds: string[]
  oldCheckpoints: Checkpoint[]
  logId: string
}

export async function adaptPlan(input: {
  plan: Plan
  reason: string
  trigger: 'auto' | 'manual'
  settings?: AppSettings
  signal?: AbortSignal
}): Promise<{ plan: Plan; summary: string; adjustments: string[]; undo: AdaptationUndo }> {
  const settings = input.settings ?? await getSettings()
  const today = todayStr()
  const plan = input.plan
  const futureDays = plan.daysPlan.filter((d) => d.date > today)
  if (futureDays.length === 0) {
    throw new PlanError('NO_FUTURE_DAYS', '这条规划没有可调整的未来了。可以“再排一程”。')
  }
  const [allTasks, checkins] = await Promise.all([
    db.tasks.where('planId').equals(plan.id).toArray(),
    db.checkins.orderBy('createdAt').reverse().limit(12).toArray(),
  ])
  const titleMap = new Map(allTasks.map((t) => [t.id, t.title]))
  const checkinLines = checkins.map((c) => {
    const status = c.status === 'done' ? '做完了' : c.status === 'partial' ? '只做了一半' : '没做'
    return `- ${c.date} 《${titleMap.get(c.taskId) || '任务'}》${status}${c.difficulty ? `，难度 ${c.difficulty}/5` : ''}${c.note ? `，备注：${c.note}` : ''}`
  })
  const pastSummary = allTasks
    .filter((t) => t.date <= today && t.status !== 'todo')
    .slice(-10)
    .map((t) => `${t.date} ${t.title}（${t.status === 'done' ? '完成' : t.status === 'partial' ? '一半' : '没做'}）`)
  const futureDates = futureDays.map((d) => d.date)
  const lines: string[] = [
    `规划：《${plan.title}》`,
    `目标：${plan.goal}`,
    `每天可用时间：${plan.minutesPerDay} 分钟。`,
    `今天：${today}。`,
    `这次调整的原因：${input.reason}`,
    '',
    '【最近的打卡】',
    ...(checkinLines.length ? checkinLines : ['（暂时没有打卡记录）']),
    '',
    '【已结束/今天的任务结果】',
    ...(pastSummary.length ? pastSummary : ['（暂无）']),
    '',
    `【需要调整的未来日期】${futureDates.join('、')}`,
    '',
    '【这些日期原来的安排】',
    ...futureDays.map((d) => {
      const tasks = d.tasks.map((t) => `${t.title}（${t.minutes}分钟；验收：${t.acceptance}）`).join('；')
      return `- ${d.date} ${d.focus}：${tasks}`
    }),
    '',
    `请只修改上面这些日期，覆盖每一个日期，调用 submit_adaptation。每天总时长不超过 ${Math.round(plan.minutesPerDay * 1.1)} 分钟。`,
  ]
  const messages: ApiMessage[] = [{ role: 'user', content: [{ type: 'text', text: lines.join('\n') }] }]
  let parsed: {
    summary: string
    adjustments: string[]
    days: { date: string; focus: string; tasks: PlanTaskSpec[] }[]
    checkpoints: { date: string; criteria: string }[]
  } | null = null
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    const requestMessages = [...messages]
    if (attempt > 0) {
      requestMessages.push({
        role: 'user',
        content: [{
          type: 'text',
          text: `上一次输出不合格：${lastError instanceof Error ? lastError.message : '格式错误'}。请重新调用 submit_adaptation，必须覆盖 ${futureDates.join('、')} 的每一天，每天至少 1 个任务，总时长不超过 ${Math.round(plan.minutesPerDay * 1.1)} 分钟。`,
        }],
      })
    }
    try {
      const result = await callStructuredTool({
        settings,
        system: ADAPT_SYSTEM,
        messages: requestMessages,
        tool: ADAPT_TOOL,
        toolName: 'submit_adaptation',
        thinking: 'low',
        maxTokens: 9000,
        signal: input.signal,
      })
      const obj = asRecord(result.data)
      const summary = cleanText(obj.summary, 500)
      const adjustments = uniqueStrings(obj.adjustments, 6, 160)
      const dayMap = new Map<string, { date: string; focus: string; tasks: PlanTaskSpec[] }>()
      for (const raw of asArray(obj.days)) {
        const d = asRecord(raw)
        const date = cleanText(d.date, 10)
        if (!validDateStr(date)) continue
        const tasks: PlanTaskSpec[] = []
        for (const t of asArray(d.tasks).slice(0, 6)) {
          const spec = parseTaskSpec(t)
          if (spec) tasks.push(spec)
        }
        if (tasks.length === 0) continue
        dayMap.set(date, { date, focus: cleanText(d.focus, 100) || `调整后的 ${date}`, tasks })
      }
      const missing = futureDates.filter((date) => !dayMap.has(date))
      if (missing.length) throw new PlanError('MISSING_DATES', `没有覆盖这些日期：${missing.join('、')}`)
      for (const day of dayMap.values()) {
        const total = day.tasks.reduce((n, t) => n + t.minutes, 0)
        if (total > plan.minutesPerDay * 1.5) throw new PlanError('TOO_LONG', `${day.date} 排了 ${total} 分钟，超过上限。`)
      }
      if (!summary) throw new PlanError('EMPTY_SUMMARY', '缺少 summary。')
      const checkpoints: { date: string; criteria: string }[] = []
      for (const c of asArray(obj.checkpoints)) {
        const co = asRecord(c)
        const date = cleanText(co.date, 10)
        const criteria = cleanText(co.criteria, 200)
        if (validDateStr(date) && date > today && criteria) checkpoints.push({ date, criteria })
      }
      parsed = { summary, adjustments, days: futureDates.map((date) => dayMap.get(date)!), checkpoints }
      break
    } catch (err) {
      lastError = err
      if (input.signal?.aborted) throw err
      if (err instanceof PlanError) continue
      throw err
    }
  }
  if (!parsed) {
    throw new PlanError('BAD_ADAPTATION', `这次没调好（${lastError instanceof Error ? lastError.message : '格式错误'}），再试一次。`)
  }

  const now = Date.now()
  const logId = uid('adapt')
  const oldFutureDays = plan.daysPlan.filter((d) => d.date > today).map((d) => ({ ...d, tasks: d.tasks.map((t) => ({ ...t })) }))
  const oldFutureTasks = allTasks.filter((t) => t.date > today)
  const oldTodoFuture = oldFutureTasks.filter((t) => t.status === 'todo')
  const oldCheckpoints = plan.checkpoints.map((c) => ({ ...c }))
  const phaseForDate = (date: string): number => {
    const existing = plan.daysPlan.find((d) => d.date === date)
    if (existing) return existing.phase
    const before = plan.daysPlan.filter((d) => d.date <= date).at(-1)
    return before?.phase ?? 0
  }
  const newDays = new Map(parsed.days.map((d) => [d.date, d]))
  const updatedDaysPlan: PlanDay[] = plan.daysPlan.map((day) => {
    if (day.date <= today) return day
    const next = newDays.get(day.date)
    if (!next) return day
    return {
      date: day.date,
      phase: phaseForDate(day.date),
      focus: next.focus,
      tasks: next.tasks,
    }
  })
  const newCheckpoints = [
    ...plan.checkpoints.filter((c) => c.date <= today),
    ...parsed.checkpoints.map((c) => ({ date: c.date, criteria: c.criteria })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  const log: AdaptationLog = {
    id: logId,
    at: now,
    trigger: input.trigger,
    summary: parsed.summary,
    adjustments: parsed.adjustments,
    reason: input.reason,
  }
  const nextPlan: Plan = {
    ...plan,
    daysPlan: updatedDaysPlan,
    checkpoints: newCheckpoints,
    adaptationLog: [...plan.adaptationLog, log],
    updatedAt: now,
  }
  const createdTasks: StudyTask[] = []
  const deletedIds: string[] = []
  for (const day of updatedDaysPlan) {
    if (day.date <= today) continue
    const oldTodo = oldTodoFuture.filter((t) => t.date === day.date)
    deletedIds.push(...oldTodo.map((t) => t.id))
    day.tasks.forEach((spec, index) => {
      createdTasks.push({
        id: uid('task'),
        title: spec.title,
        detail: day.focus,
        acceptance: spec.acceptance,
        date: day.date,
        minutes: spec.minutes,
        kind: spec.kind,
        status: 'todo',
        xp: computeTaskXp(spec.minutes),
        planId: plan.id,
        planPhase: day.phase,
        source: 'plan',
        createdAt: now + index,
        updatedAt: now + index,
      })
    })
  }
  await db.transaction('rw', [db.plans, db.tasks, db.checkins], async () => {
    if (deletedIds.length) {
      await db.tasks.bulkDelete(deletedIds)
      const related = await db.checkins.where('taskId').anyOf(deletedIds).toArray()
      if (related.length) await db.checkins.bulkDelete(related.map((c) => c.id))
    }
    if (createdTasks.length) await db.tasks.bulkPut(createdTasks)
    await db.plans.put(nextPlan)
  })
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'plans' } }))
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'tasks' } }))
  return {
    plan: nextPlan,
    summary: parsed.summary,
    adjustments: parsed.adjustments,
    undo: {
      planId: plan.id,
      oldFutureDays,
      oldFutureTasks,
      createdTaskIds: createdTasks.map((t) => t.id),
      oldCheckpoints,
      logId,
    },
  }
}

export async function undoAdaptation(undo: AdaptationUndo): Promise<void> {
  const plan = await db.plans.get(undo.planId)
  if (!plan) return
  const today = todayStr()
  const keepPast = plan.daysPlan.filter((d) => d.date <= today)
  const restoredDays = [...keepPast, ...undo.oldFutureDays].sort((a, b) => a.date.localeCompare(b.date))
  const nextPlan: Plan = {
    ...plan,
    daysPlan: restoredDays,
    checkpoints: undo.oldCheckpoints,
    adaptationLog: plan.adaptationLog.filter((l) => l.id !== undo.logId),
    updatedAt: Date.now(),
  }
  await db.transaction('rw', [db.plans, db.tasks, db.checkins], async () => {
    if (undo.createdTaskIds.length) {
      await db.tasks.bulkDelete(undo.createdTaskIds)
      const related = await db.checkins.where('taskId').anyOf(undo.createdTaskIds).toArray()
      if (related.length) await db.checkins.bulkDelete(related.map((c) => c.id))
    }
    if (undo.oldFutureTasks.length) await db.tasks.bulkPut(undo.oldFutureTasks)
    await db.plans.put(nextPlan)
  })
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'plans' } }))
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'tasks' } }))
}

export async function archivePlan(planId: string): Promise<void> {
  const plan = await db.plans.get(planId)
  if (!plan) return
  const today = todayStr()
  const tasks = await db.tasks.where('planId').equals(planId).toArray()
  const todoFuture = tasks.filter((t) => t.date >= today && t.status === 'todo')
  await db.transaction('rw', [db.plans, db.tasks], async () => {
    if (todoFuture.length) await db.tasks.bulkDelete(todoFuture.map((t) => t.id))
    await db.plans.put({ ...plan, status: 'archived', updatedAt: Date.now() })
  })
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'plans' } }))
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'tasks' } }))
}

export async function completePlan(planId: string): Promise<void> {
  const plan = await db.plans.get(planId)
  if (!plan) return
  await db.plans.put({ ...plan, status: 'completed', updatedAt: Date.now() })
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'plans' } }))
}
