import { db, getSettings, uid } from './db'
import { dateFromAny } from './schedule'
import {
  addNote,
  addReviewItems,
  addSchedule,
  addTask,
  deleteSchedule,
  deleteTask,
  updateSchedule,
  updateTask,
} from './actions'
import { generatePlan } from './plans'
import { generateExerciseSet } from './exercises'
import { searchWeb } from './ai'
import { OJ_LIST } from '../data/content'
import type {
  AppSettings,
  Memory,
  OjId,
  ScheduleCategory,
  ScheduleEvent,
  StudyTask,
  TaskKind,
  ToolEvent,
  ToolUndo,
} from './types'
import { asArray, asNumber, asRecord, asString, cleanText, normalizeTaskKind, uniqueStrings } from './validate'

export interface ChatToolContext {
  conversationId: string
  conversationTitle: string
  settings?: AppSettings
  signal?: AbortSignal
}

export interface ChatToolSpec {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

const scheduleChangeSchema = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['add', 'update', 'delete'] },
    id: { type: 'string' },
    title: { type: 'string' },
    date: { type: 'string' },
    startTime: { type: 'string' },
    endTime: { type: 'string' },
    note: { type: 'string' },
    category: { type: 'string', enum: ['study', 'class', 'exam', 'life', 'other'] },
    repeat: { type: 'string', enum: ['none', 'weekly'] },
    repeatUntil: { type: 'string' },
  },
  required: ['action'],
}

const taskChangeSchema = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['add', 'update', 'delete'] },
    id: { type: 'string' },
    title: { type: 'string' },
    detail: { type: 'string' },
    acceptance: { type: 'string' },
    date: { type: 'string' },
    minutes: { type: 'integer' },
    kind: { type: 'string', enum: ['learn', 'practice', 'review', 'project', 'read', 'write', 'exercise', 'schedule', 'custom'] },
  },
  required: ['action'],
}

export const CHAT_TOOLS: ChatToolSpec[] = [
  {
    name: 'manage_schedule',
    description: 'Add, update, or delete schedule events. Use when the user asks to add, move, change, or remove something on their calendar. Always pass the existing event id for update/delete. Dates are YYYY-MM-DD.',
    input_schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        changes: { type: 'array', items: scheduleChangeSchema },
      },
      required: ['summary', 'changes'],
    },
  },
  {
    name: 'manage_tasks',
    description: 'Add, update, or delete checkable study tasks. Use for to-do items, daily tasks and acceptance criteria. Do not use for fixed calendar events; use manage_schedule for those.',
    input_schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        changes: { type: 'array', items: taskChangeSchema },
      },
      required: ['summary', 'changes'],
    },
  },
  {
    name: 'remember',
    description: 'Remember durable preferences, goals, habits or important facts about the user. Use when the user says "以后…", "记住…", or shares a lasting preference. Do not store temporary moods or one-off plans.',
    input_schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              kind: { type: 'string', enum: ['preference', 'fact', 'goal', 'style'] },
            },
            required: ['text', 'kind'],
          },
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'add_review_items',
    description: 'ONLY when the user explicitly asks to add something to review (e.g. "加入复习/做成复习卡"). Never call this automatically after ordinary explanations or lookups.',
    input_schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              question: { type: 'string' },
              answer: { type: 'string' },
              explanation: { type: 'string' },
              subject: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['question', 'answer'],
          },
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'save_note',
    description: 'ONLY when the user explicitly asks to write something down, or says "记一下/整理一下/存成笔记". Do not call this on your own; automatic notes are handled by the app separately. Content should be short, plain Chinese, minimal markdown, with formulas in LaTeX.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        subject: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        content: { type: 'string' },
      },
      required: ['title', 'subject', 'tags', 'content'],
    },
  },
  {
    name: 'search_web',
    description: 'Search the web for current learning resources, docs, OJ problem sets, or facts that need verification. Returns real search results. Use when the user asks for resources / OJ problems / current info, or when you are unsure.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
  {
    name: 'create_learning_plan',
    description: 'Create and save a full multi-day learning plan with daily tasks and resources. Only use when the user explicitly wants a roadmap/plan for a goal. For today\'s to-do list use manage_tasks. It can take a while.',
    input_schema: {
      type: 'object',
      properties: {
        goal: { type: 'string' },
        days: { type: 'integer' },
        minutesPerDay: { type: 'integer' },
        level: { type: 'string' },
      },
      required: ['goal'],
    },
  },
  {
    name: 'create_exercise_set',
    description: 'Create and save a practice set. Use when the user explicitly asks for exercises / OJ problems. source "ai" = generated problems; source "oj" = real problems found from chosen OJs. Adds a task for today.',
    input_schema: {
      type: 'object',
      properties: {
        topic: { type: 'string' },
        count: { type: 'integer' },
        difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
        source: { type: 'string', enum: ['ai', 'oj'] },
        ojSites: { type: 'array', items: { type: 'string' } },
      },
      required: ['topic', 'source'],
    },
  },
]

function scheduleSnapshot(events: ScheduleEvent[]): { deleted: ScheduleEvent[]; updated: ScheduleEvent[] } {
  return { deleted: events, updated: events }
}

function normalizeOjSites(values: unknown): OjId[] {
  const out: OjId[] = []
  for (const raw of asArray(values)) {
    const s = asString(raw).toLowerCase().trim()
    for (const oj of OJ_LIST) {
      if (oj.id === s || oj.name.toLowerCase() === s || oj.name.toLowerCase().includes(s) || s.includes(oj.id)) {
        if (!out.includes(oj.id)) out.push(oj.id)
        break
      }
    }
  }
  return out
}

function normalizeCategory(value: unknown): ScheduleCategory | undefined {
  const raw = asString(value)
  return ['study', 'class', 'exam', 'life', 'other'].includes(raw) ? raw as ScheduleCategory : undefined
}

async function execManageSchedule(input: unknown, ctx: ChatToolContext): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  const obj = asRecord(input)
  const changes = asArray(obj.changes)
  if (changes.length === 0) return { name: 'manage_schedule', input, status: 'error', error: '没有给出要改的日程。' }
  const summary = cleanText(obj.summary, 240)
  const deletedBefore: ScheduleEvent[] = []
  const updatedBefore: ScheduleEvent[] = []
  const createdIds: string[] = []
  const applied: string[] = []
  let failure: string | undefined
  for (const raw of changes.slice(0, 8)) {
    const change = asRecord(raw)
    const action = asString(change.action).toLowerCase()
    try {
      if (action === 'add') {
        const event = await addSchedule({
          title: cleanText(change.title, 100),
          date: cleanText(change.date, 10) || dateFromAny(change.date) || '',
          startTime: asString(change.startTime) || undefined,
          endTime: asString(change.endTime) || undefined,
          note: cleanText(change.note, 300) || undefined,
          category: normalizeCategory(change.category),
          repeat: asString(change.repeat) === 'weekly' ? 'weekly' : 'none',
          repeatUntil: cleanText(change.repeatUntil, 10) || undefined,
          source: 'chat',
        })
        createdIds.push(event.id)
        applied.push(`加上「${event.title}」${event.date}${event.startTime ? ` ${event.startTime}` : ''}`)
      } else if (action === 'update') {
        const id = asString(change.id)
        const before = await db.schedule.get(id)
        if (!before) throw new Error('找不到要修改的日程。')
        updatedBefore.push({ ...before })
        const patch: Record<string, unknown> = {}
        if (change.title !== undefined) patch.title = cleanText(change.title, 100)
        if (change.date !== undefined) patch.date = cleanText(change.date, 10)
        if (change.startTime !== undefined) patch.startTime = asString(change.startTime)
        if (change.endTime !== undefined) patch.endTime = asString(change.endTime)
        if (change.note !== undefined) patch.note = cleanText(change.note, 300)
        if (change.category !== undefined) patch.category = normalizeCategory(change.category)
        if (change.repeat !== undefined) patch.repeat = asString(change.repeat) === 'weekly' ? 'weekly' : 'none'
        if (change.repeatUntil !== undefined) patch.repeatUntil = cleanText(change.repeatUntil, 10)
        const event = await updateSchedule(id, patch)
        applied.push(`改了「${event.title}」→ ${event.date}${event.startTime ? ` ${event.startTime}` : ''}`)
      } else if (action === 'delete') {
        const id = asString(change.id)
        const before = await db.schedule.get(id)
        if (!before) throw new Error('找不到要删除的日程。')
        deletedBefore.push({ ...before })
        await deleteSchedule(id)
        applied.push(`删掉「${before.title}」${before.date}`)
      } else {
        throw new Error(`不支持的操作：${action}`)
      }
    } catch (err) {
      failure = err instanceof Error ? err.message : '改日程时出错了。'
      break
    }
  }
  if (applied.length === 0) {
    return { name: 'manage_schedule', input, status: 'error', error: failure || '没有改成任何日程。' }
  }
  const undo: ToolUndo = {
    kind: 'schedule',
    before: { deleted: deletedBefore, updated: updatedBefore },
    createdIds,
  }
  return {
    name: 'manage_schedule',
    input,
    status: failure ? 'error' : 'ok',
    error: failure,
    summary: summary || applied.join('；'),
    undo,
    result: {
      ok: !failure,
      summary: summary || applied.join('；'),
      applied,
      error: failure,
      changedIds: [...createdIds, ...updatedBefore.map((e) => e.id), ...deletedBefore.map((e) => e.id)],
    },
  }
}

async function execManageTasks(input: unknown): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  const obj = asRecord(input)
  const changes = asArray(obj.changes)
  if (changes.length === 0) return { name: 'manage_tasks', input, status: 'error', error: '没有给出要改的任务。' }
  const summary = cleanText(obj.summary, 240)
  const deletedBefore: StudyTask[] = []
  const updatedBefore: StudyTask[] = []
  const createdIds: string[] = []
  const applied: string[] = []
  let failure: string | undefined
  for (const raw of changes.slice(0, 8)) {
    const change = asRecord(raw)
    const action = asString(change.action).toLowerCase()
    try {
      if (action === 'add') {
        const date = dateFromAny(change.date) || cleanText(change.date, 10) || undefined
        const task = await addTask({
          title: cleanText(change.title, 100),
          detail: cleanText(change.detail, 400) || undefined,
          acceptance: cleanText(change.acceptance, 180) || undefined,
          date: date || undefined,
          minutes: Math.round(asNumber(change.minutes, 30)),
          kind: normalizeTaskKind(change.kind) as TaskKind,
          source: 'chat',
        })
        createdIds.push(task.id)
        applied.push(`加上任务「${task.title}」${task.date}`)
      } else if (action === 'update') {
        const id = asString(change.id)
        const before = await db.tasks.get(id)
        if (!before) throw new Error('找不到要修改的任务。')
        updatedBefore.push({ ...before })
        const patch: Record<string, unknown> = {}
        if (change.title !== undefined) patch.title = cleanText(change.title, 100)
        if (change.detail !== undefined) patch.detail = cleanText(change.detail, 400)
        if (change.acceptance !== undefined) patch.acceptance = cleanText(change.acceptance, 180)
        if (change.date !== undefined) patch.date = dateFromAny(change.date) || cleanText(change.date, 10)
        if (change.minutes !== undefined) patch.minutes = Math.round(asNumber(change.minutes, before.minutes))
        if (change.kind !== undefined) patch.kind = normalizeTaskKind(change.kind)
        const task = await updateTask(id, patch)
        applied.push(`改了任务「${task.title}」→ ${task.date}`)
      } else if (action === 'delete') {
        const id = asString(change.id)
        const before = await db.tasks.get(id)
        if (!before) throw new Error('找不到要删除的任务。')
        deletedBefore.push({ ...before })
        await deleteTask(id)
        applied.push(`删掉任务「${before.title}」`)
      } else {
        throw new Error(`不支持的操作：${action}`)
      }
    } catch (err) {
      failure = err instanceof Error ? err.message : '改任务时出错了。'
      break
    }
  }
  if (applied.length === 0) {
    return { name: 'manage_tasks', input, status: 'error', error: failure || '没有改成任何任务。' }
  }
  const undo: ToolUndo = {
    kind: 'tasks',
    before: { deleted: deletedBefore, updated: updatedBefore },
    createdIds,
  }
  return {
    name: 'manage_tasks',
    input,
    status: failure ? 'error' : 'ok',
    error: failure,
    summary: summary || applied.join('；'),
    undo,
    result: { ok: !failure, summary: summary || applied.join('；'), applied, error: failure },
  }
}

async function execRemember(input: unknown): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  const obj = asRecord(input)
  const items = asArray(obj.items)
  const existing = await db.memories.toArray()
  const seen = new Set(existing.map((m) => m.text.trim().toLowerCase()))
  const saved: string[] = []
  for (const raw of items.slice(0, 6)) {
    const io = asRecord(raw)
    const text = cleanText(io.text, 240)
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const kindRaw = asString(io.kind)
    const kind: Memory['kind'] = ['preference', 'fact', 'goal', 'style'].includes(kindRaw) ? kindRaw as Memory['kind'] : 'preference'
    await db.memories.put({ id: uid('mem'), text, kind, createdAt: Date.now(), source: 'chat' })
    saved.push(text)
  }
  if (saved.length === 0) {
    return { name: 'remember', input, status: 'ok', summary: '这些已经记过了。', result: { ok: true, saved: [], note: '已经记住，没有新增。' } }
  }
  return {
    name: 'remember',
    input,
    status: 'ok',
    summary: `记住：${saved.join('；')}`,
    result: { ok: true, saved },
  }
}

async function execAddReview(input: unknown): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  const obj = asRecord(input)
  const items: Array<{ question: string; answer: string; explanation?: string; subject?: string; tags?: string[] }> = []
  for (const raw of asArray(obj.items).slice(0, 8)) {
    const io = asRecord(raw)
    const question = cleanText(io.question, 1200)
    const answer = cleanText(io.answer, 1200)
    if (!question || !answer) continue
    items.push({
      question,
      answer,
      explanation: cleanText(io.explanation, 1000) || undefined,
      subject: cleanText(io.subject, 40) || undefined,
      tags: uniqueStrings(io.tags, 4, 24),
    })
  }
  if (items.length === 0) return { name: 'add_review_items', input, status: 'error', error: '没有可加入的复习题。' }
  const created = await addReviewItems(items, 'ai')
  return {
    name: 'add_review_items',
    input,
    status: 'ok',
    summary: `加入 ${created.length} 张复习卡`,
    result: { ok: true, count: created.length, ids: created.map((c) => c.id) },
  }
}

async function execSaveNote(input: unknown, ctx: ChatToolContext): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  const obj = asRecord(input)
  const title = cleanText(obj.title, 80)
  const content = cleanText(obj.content, 12000)
  if (!title || !content) return { name: 'save_note', input, status: 'error', error: '笔记缺少标题或正文。' }
  const note = await addNote({
    title,
    content,
    subject: cleanText(obj.subject, 40) || undefined,
    tags: uniqueStrings(obj.tags, 5, 30),
    sourceConversationId: ctx.conversationId,
    sourceConversationTitle: ctx.conversationTitle,
    auto: false,
  })
  return {
    name: 'save_note',
    input,
    status: 'ok',
    summary: `记下笔记《${note.title}》`,
    result: { ok: true, noteId: note.id, title: note.title },
  }
}

async function execSearchWeb(input: unknown, ctx: ChatToolContext): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  const obj = asRecord(input)
  const query = cleanText(obj.query, 240)
  if (!query) return { name: 'search_web', input, status: 'error', error: '缺少搜索词。' }
  const settings = ctx.settings ?? await getSettings()
  const search = await searchWeb(query, settings, { maxUses: 2, signal: ctx.signal })
  const results = search.results.slice(0, 10).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: (r.snippet || '').slice(0, 300),
  }))
  return {
    name: 'search_web',
    input,
    status: 'ok',
    summary: `搜了：${query}（${results.length} 条）`,
    result: { ok: true, query, results },
  }
}

async function execCreatePlan(input: unknown, ctx: ChatToolContext): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  const obj = asRecord(input)
  const goal = cleanText(obj.goal, 800)
  if (!goal) return { name: 'create_learning_plan', input, status: 'error', error: '缺少学习目标。' }
  const settings = ctx.settings ?? await getSettings()
  const days = clampInt(asNumber(obj.days, settings.daysPerPlan || 7), 3, 14)
  const minutesPerDay = clampInt(asNumber(obj.minutesPerDay, settings.dailyMinutes || 240), 30, 720)
  const plan = await generatePlan({
    goal,
    days,
    minutesPerDay,
    level: cleanText(obj.level, 120) || undefined,
    settings,
    signal: ctx.signal,
  })
  const taskCount = plan.daysPlan.reduce((n, d) => n + d.tasks.length, 0)
  return {
    name: 'create_learning_plan',
    input,
    status: 'ok',
    summary: `排好了《${plan.title}》：${plan.days} 天，${taskCount} 个任务`,
    result: {
      ok: true,
      planId: plan.id,
      title: plan.title,
      days: plan.days,
      taskCount,
      summary: plan.summary,
      startDate: plan.startDate,
      endDate: plan.endDate,
      phases: plan.phases.map((p) => p.title),
    },
  }
}

async function execCreateExercises(input: unknown, ctx: ChatToolContext): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  const obj = asRecord(input)
  const sourceRaw = asString(obj.source).toLowerCase()
  const sites = normalizeOjSites(obj.ojSites)
  const source = sourceRaw === 'oj' ? 'oj' : 'ai'
  const topic = cleanText(obj.topic, 120)
  if (!topic) return { name: 'create_exercise_set', input, status: 'error', error: '缺少出题主题。' }
  const settings = ctx.settings ?? await getSettings()
  const count = clampInt(asNumber(obj.count, 5), 1, source === 'oj' ? 8 : 10)
  const difficultyRaw = asString(obj.difficulty)
  const difficulty = difficultyRaw === 'easy' || difficultyRaw === 'hard' ? difficultyRaw : 'medium'
  const { set, notes } = await generateExerciseSet({
    topic,
    count,
    difficulty,
    source,
    ojSites: source === 'oj' ? (sites.length ? sites : settings.preferredOjs) : undefined,
    addTask: true,
    settings,
    signal: ctx.signal,
  })
  return {
    name: 'create_exercise_set',
    input,
    status: 'ok',
    summary: `出了一套题：《${set.title}》（${set.problems.length} 道${source === 'oj' ? ' OJ 题' : '题'}）`,
    result: {
      ok: true,
      setId: set.id,
      title: set.title,
      count: set.problems.length,
      source: set.source,
      problems: set.problems.map((p) => ({ title: p.title, url: p.url, oj: p.oj })),
      notes,
    },
  }
}

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(Number.isFinite(n) ? n : min)))
}

export async function executeChatTool(name: string, input: unknown, ctx: ChatToolContext): Promise<Omit<ToolEvent, 'id' | 'createdAt'>> {
  try {
    switch (name) {
      case 'manage_schedule': return await execManageSchedule(input, ctx)
      case 'manage_tasks': return await execManageTasks(input)
      case 'remember': return await execRemember(input)
      case 'add_review_items': return await execAddReview(input)
      case 'save_note': return await execSaveNote(input, ctx)
      case 'search_web': return await execSearchWeb(input, ctx)
      case 'create_learning_plan': return await execCreatePlan(input, ctx)
      case 'create_exercise_set': return await execCreateExercises(input, ctx)
      default:
        return { name, input, status: 'error', error: `未知工具：${name}` }
    }
  } catch (err) {
    return {
      name,
      input,
      status: 'error',
      error: err instanceof Error ? err.message : '操作失败了。',
    }
  }
}

export function toolDisplayName(name: string): string {
  switch (name) {
    case 'manage_schedule': return '改日程'
    case 'manage_tasks': return '改任务'
    case 'remember': return '记住'
    case 'add_review_items': return '加复习卡'
    case 'save_note': return '记笔记'
    case 'search_web': return '查资料'
    case 'create_learning_plan': return '排学习规划'
    case 'create_exercise_set': return '出习题'
    default: return name
  }
}

export function toolStatusLine(name: string): string {
  switch (name) {
    case 'manage_schedule': return '正在修改日程……'
    case 'manage_tasks': return '正在修改任务……'
    case 'remember': return '正在记录偏好……'
    case 'search_web': return '正在搜索资料……'
    case 'create_learning_plan': return '正在排学习规划……'
    case 'create_exercise_set': return '正在出题……'
    case 'save_note': return '正在整理笔记……'
    case 'add_review_items': return '正在生成复习卡……'
    default: return '正在处理……'
  }
}
