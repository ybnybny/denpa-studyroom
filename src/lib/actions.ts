import { db, uid } from './db'
import { addDays, todayStr, validDateStr } from './dates'
import { dateFromAny, normalizeTime } from './schedule'
import { awardXp, checkAchievements } from './progression'
import { emit } from './bus'
import type {
  Checkin,
  Note,
  ReviewItem,
  ScheduleCategory,
  ScheduleEvent,
  StudyTask,
  TaskKind,
  TaskStatus,
  ToolUndo,
} from './types'

export const ACCEPTANCE_PLACEHOLDER = '完成这件事，并写下一句话总结：我做了什么 / 卡在哪里。'

export function computeTaskXp(minutes: number): number {
  return Math.max(10, Math.min(40, Math.round((Number.isFinite(minutes) ? minutes : 30) / 5) + 10))
}

export function taskXpForStatus(task: Pick<StudyTask, 'xp'>, status: TaskStatus): number {
  if (status === 'done') return task.xp
  if (status === 'partial') return Math.floor(task.xp / 2)
  return 0
}

export interface NewTaskInput {
  title: string
  detail?: string
  acceptance?: string
  date?: string
  minutes?: number
  kind?: TaskKind
  source?: StudyTask['source']
  planId?: string
  planPhase?: number
  scheduleEventId?: string
  xp?: number
}

export async function addTask(input: NewTaskInput): Promise<StudyTask> {
  const title = (input.title || '').trim()
  if (!title) throw new Error('任务需要一个标题。')
  const date = input.date && validDateStr(input.date) ? input.date : todayStr()
  const minutes = Math.max(5, Math.min(600, Math.round(Number(input.minutes) || 30)))
  const now = Date.now()
  const task: StudyTask = {
    id: uid('task'),
    title: title.slice(0, 120),
    detail: input.detail?.trim() || undefined,
    acceptance: (input.acceptance || '').trim().slice(0, 200) || ACCEPTANCE_PLACEHOLDER,
    date,
    minutes,
    kind: input.kind || 'custom',
    status: 'todo',
    xp: input.xp ?? computeTaskXp(minutes),
    planId: input.planId,
    planPhase: input.planPhase,
    scheduleEventId: input.scheduleEventId,
    source: input.source || 'manual',
    createdAt: now,
    updatedAt: now,
  }
  await db.tasks.put(task)
  emit('data-changed', { table: 'tasks' })
  return task
}

export interface TaskPatch {
  title?: string
  detail?: string
  acceptance?: string
  date?: string
  minutes?: number
  kind?: TaskKind
  status?: TaskStatus
  difficulty?: 1 | 2 | 3 | 4 | 5
  note?: string
}

export async function updateTask(id: string, patch: TaskPatch): Promise<StudyTask> {
  const current = await db.tasks.get(id)
  if (!current) throw new Error('找不到这个任务，可能已经被删掉了。')
  const next: StudyTask = { ...current, ...patch, updatedAt: Date.now() }
  if (patch.title !== undefined) next.title = patch.title.trim().slice(0, 120) || current.title
  if (patch.acceptance !== undefined) next.acceptance = patch.acceptance.trim().slice(0, 200) || ACCEPTANCE_PLACEHOLDER
  if (patch.date !== undefined) {
    if (!validDateStr(patch.date)) throw new Error('日期格式不对，应该是 YYYY-MM-DD。')
    next.date = patch.date
  }
  if (patch.minutes !== undefined) next.minutes = Math.max(5, Math.min(600, Math.round(patch.minutes) || 30))
  if (current.status === 'todo' && (patch.minutes !== undefined || patch.acceptance !== undefined)) {
    next.xp = computeTaskXp(next.minutes)
  }
  await db.tasks.put(next)
  emit('data-changed', { table: 'tasks' })
  return next
}

export async function deleteTask(id: string): Promise<void> {
  await db.tasks.delete(id)
  const checkins = await db.checkins.where('taskId').equals(id).toArray()
  if (checkins.length) await db.checkins.bulkDelete(checkins.map((c) => c.id))
  emit('data-changed', { table: 'tasks' })
}

export interface CheckinInput {
  status: 'done' | 'partial' | 'skipped'
  difficulty?: 1 | 2 | 3 | 4 | 5
  note?: string
  minutes?: number
}

export async function checkinTask(taskId: string, input: CheckinInput): Promise<{
  task: StudyTask
  checkin: Checkin
  xpDelta: number
  previousStatus: TaskStatus
}> {
  const task = await db.tasks.get(taskId)
  if (!task) throw new Error('找不到这个任务。')
  const existing = await db.checkins.where('taskId').equals(taskId).first()
  const previousStatus = task.status
  const oldXp = taskXpForStatus(task, previousStatus)
  const newXp = taskXpForStatus(task, input.status)
  const delta = newXp - oldXp
  const now = Date.now()
  const today = todayStr()
  const nextTask: StudyTask = {
    ...task,
    status: input.status === 'skipped' ? 'skipped' : input.status,
    difficulty: input.difficulty ?? task.difficulty,
    note: input.note?.trim() || task.note,
    completedAt: input.status === 'skipped' ? undefined : now,
    updatedAt: now,
  }
  const checkin: Checkin = {
    id: existing?.id || uid('chk'),
    taskId,
    date: today,
    status: input.status,
    difficulty: input.difficulty ?? existing?.difficulty,
    note: input.note?.trim() || existing?.note,
    minutes: input.minutes ?? existing?.minutes ?? task.minutes,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  }
  await db.transaction('rw', [db.tasks, db.checkins], async () => {
    await db.tasks.put(nextTask)
    await db.checkins.put(checkin)
  })
  if (delta !== 0) {
    await awardXp(delta, delta > 0 ? '打卡' : '调整打卡')
  }
  if (input.status !== 'skipped') {
    await checkAchievements()
  }
  emit('data-changed', { table: 'tasks' })
  return { task: nextTask, checkin, xpDelta: delta, previousStatus }
}

export async function resetCheckin(taskId: string): Promise<void> {
  const task = await db.tasks.get(taskId)
  if (!task) return
  const oldXp = taskXpForStatus(task, task.status)
  await db.checkins.where('taskId').equals(taskId).delete()
  await db.tasks.put({ ...task, status: 'todo', completedAt: undefined, difficulty: undefined, note: undefined, updatedAt: Date.now() })
  if (oldXp > 0) await awardXp(-oldXp, '撤销打卡')
  emit('data-changed', { table: 'tasks' })
}

export interface NewScheduleInput {
  title: string
  date: string
  startTime?: string
  endTime?: string
  note?: string
  category?: ScheduleCategory
  repeat?: 'none' | 'weekly'
  repeatUntil?: string
  source?: 'manual' | 'chat'
}

function normalizeCategory(value: unknown): ScheduleCategory {
  return ['study', 'class', 'exam', 'life', 'other'].includes(String(value)) ? value as ScheduleCategory : 'study'
}

function validateEventTimes(start?: string, end?: string): void {
  if (start && end && end < start) throw new Error('结束时间不能早于开始时间。')
}

export async function addSchedule(input: NewScheduleInput): Promise<ScheduleEvent> {
  const title = (input.title || '').trim()
  if (!title) throw new Error('日程需要一个标题。')
  const date = dateFromAny(input.date)
  if (!date) throw new Error('日程日期不对，应该是 YYYY-MM-DD。')
  const startTime = normalizeTime(input.startTime)
  const endTime = normalizeTime(input.endTime)
  validateEventTimes(startTime, endTime)
  const repeat = input.repeat === 'weekly' ? 'weekly' : 'none'
  let repeatUntil = input.repeatUntil && validDateStr(input.repeatUntil) ? input.repeatUntil : undefined
  if (repeatUntil && repeatUntil < date) repeatUntil = date
  const now = Date.now()
  const event: ScheduleEvent = {
    id: uid('evt'),
    title: title.slice(0, 100),
    date,
    startTime,
    endTime,
    note: input.note?.trim() || undefined,
    category: normalizeCategory(input.category),
    repeat,
    repeatUntil: repeat === 'weekly' ? repeatUntil : undefined,
    source: input.source || 'manual',
    createdAt: now,
    updatedAt: now,
  }
  await db.schedule.put(event)
  emit('data-changed', { table: 'schedule' })
  return event
}

export interface SchedulePatch {
  title?: string
  date?: string
  startTime?: string | null
  endTime?: string | null
  note?: string | null
  category?: ScheduleCategory
  repeat?: 'none' | 'weekly'
  repeatUntil?: string | null
}

export async function updateSchedule(id: string, patch: SchedulePatch): Promise<ScheduleEvent> {
  const current = await db.schedule.get(id)
  if (!current) throw new Error('找不到这条日程，可能已经被删掉了。')
  const next: ScheduleEvent = { ...current, updatedAt: Date.now() }
  if (patch.title !== undefined) next.title = patch.title.trim().slice(0, 100) || current.title
  if (patch.date !== undefined) {
    const date = dateFromAny(patch.date)
    if (!date) throw new Error('日程日期不对，应该是 YYYY-MM-DD。')
    next.date = date
  }
  if (patch.startTime !== undefined) next.startTime = normalizeTime(patch.startTime)
  if (patch.endTime !== undefined) next.endTime = normalizeTime(patch.endTime)
  validateEventTimes(next.startTime, next.endTime)
  if (patch.note !== undefined) next.note = patch.note?.trim() || undefined
  if (patch.category !== undefined) next.category = normalizeCategory(patch.category)
  if (patch.repeat !== undefined) next.repeat = patch.repeat === 'weekly' ? 'weekly' : 'none'
  if (patch.repeatUntil !== undefined) next.repeatUntil = patch.repeatUntil && validDateStr(patch.repeatUntil) ? patch.repeatUntil : undefined
  if (next.repeat !== 'weekly') next.repeatUntil = undefined
  if (next.repeatUntil && next.repeatUntil < next.date) next.repeatUntil = next.date
  await db.schedule.put(next)
  emit('data-changed', { table: 'schedule' })
  return next
}

export async function deleteSchedule(id: string): Promise<ScheduleEvent> {
  const current = await db.schedule.get(id)
  if (!current) throw new Error('找不到这条日程。')
  await db.schedule.delete(id)
  emit('data-changed', { table: 'schedule' })
  return current
}

export async function addNote(input: {
  title: string
  content: string
  subject?: string
  tags?: string[]
  sourceConversationId?: string
  sourceConversationTitle?: string
  auto?: boolean
}): Promise<Note> {
  const now = Date.now()
  const note: Note = {
    id: uid('note'),
    title: input.title.trim().slice(0, 100) || '未命名笔记',
    content: input.content.trim(),
    subject: input.subject?.trim() || undefined,
    tags: (input.tags || []).map((t) => t.trim()).filter(Boolean).slice(0, 6),
    sourceConversationId: input.sourceConversationId,
    sourceConversationTitle: input.sourceConversationTitle,
    auto: input.auto ?? false,
    createdAt: now,
    updatedAt: now,
  }
  await db.notes.put(note)
  await awardXp(10, '整理笔记')
  await checkAchievements()
  emit('data-changed', { table: 'notes' })
  return note
}

export async function deleteNote(id: string): Promise<void> {
  await db.notes.delete(id)
  emit('data-changed', { table: 'notes' })
}

export async function addReviewItems(items: Array<{
  question: string
  answer: string
  explanation?: string
  subject?: string
  tags?: string[]
}>, source: ReviewItem['source'], sourceId?: string): Promise<ReviewItem[]> {
  const now = Date.now()
  const rows: ReviewItem[] = items
    .filter((item) => item.question?.trim() && item.answer?.trim())
    .map((item) => ({
      id: uid('rev'),
      question: item.question.trim(),
      answer: item.answer.trim(),
      explanation: item.explanation?.trim() || undefined,
      subject: item.subject?.trim() || undefined,
      tags: (item.tags || []).map((t) => t.trim()).filter(Boolean).slice(0, 4),
      source,
      sourceId,
      dueAt: now,
      intervalDays: 0,
      ease: 2.3,
      reps: 0,
      lapses: 0,
      createdAt: now,
      status: 'active',
    }))
  if (rows.length) {
    await db.reviewItems.bulkPut(rows)
    emit('data-changed', { table: 'reviewItems' })
  }
  return rows
}

export async function addTaskSpecsForDate(
  date: string,
  specs: Array<{ title: string; minutes: number; acceptance: string; kind?: TaskKind; detail?: string }>,
  opts: { source: StudyTask['source']; planId?: string; planPhase?: number } = { source: 'manual' },
): Promise<StudyTask[]> {
  const created: StudyTask[] = []
  for (const spec of specs) {
    const task = await addTask({
      title: spec.title,
      detail: spec.detail,
      acceptance: spec.acceptance,
      date,
      minutes: spec.minutes,
      kind: spec.kind || 'learn',
      source: opts.source,
      planId: opts.planId,
      planPhase: opts.planPhase,
    })
    created.push(task)
  }
  return created
}

export async function applyScheduleUndo(undo: ToolUndo): Promise<void> {
  const before = undo.before as { deleted?: ScheduleEvent[]; updated?: ScheduleEvent[] } | undefined
  if (!before) return
  if (undo.createdIds?.length) await db.schedule.bulkDelete(undo.createdIds)
  const restore = [...(before.deleted || []), ...(before.updated || [])]
  if (restore.length) await db.schedule.bulkPut(restore)
  emit('data-changed', { table: 'schedule' })
}

export async function applyTaskUndo(undo: ToolUndo): Promise<void> {
  const before = undo.before as { deleted?: StudyTask[]; updated?: StudyTask[] } | undefined
  if (!before) return
  if (undo.createdIds?.length) await db.tasks.bulkDelete(undo.createdIds)
  const restore = [...(before.deleted || []), ...(before.updated || [])]
  if (restore.length) await db.tasks.bulkPut(restore)
  emit('data-changed', { table: 'tasks' })
}

export async function applyUndo(undo: ToolUndo): Promise<void> {
  if (undo.kind === 'schedule') return applyScheduleUndo(undo)
  if (undo.kind === 'tasks') return applyTaskUndo(undo)
  if (undo.kind === 'plan') {
    const snap = undo.before as { plan?: import('./types').Plan; deletedTasks?: StudyTask[]; updatedTasks?: StudyTask[]; createdTaskIds?: string[]; createdPlanId?: string } | undefined
    if (!snap) return
    if (snap.createdPlanId) await db.plans.delete(snap.createdPlanId)
    if (snap.plan) await db.plans.put(snap.plan)
    if (snap.createdTaskIds?.length) await db.tasks.bulkDelete(snap.createdTaskIds)
    const restore = [...(snap.deletedTasks || []), ...(snap.updatedTasks || [])]
    if (restore.length) await db.tasks.bulkPut(restore)
    emit('data-changed', { table: 'plans' })
    emit('data-changed', { table: 'tasks' })
    return
  }
  if (undo.kind === 'exercise') {
    const snap = undo.before as { set?: import('./types').ProblemSet; createdTaskId?: string } | undefined
    if (!snap) return
    if (snap.set) await db.problemSets.delete(snap.set.id)
    if (snap.createdTaskId) await db.tasks.delete(snap.createdTaskId)
    emit('data-changed', { table: 'problemSets' })
    emit('data-changed', { table: 'tasks' })
  }
}

export async function setPlanStatus(planId: string, status: 'active' | 'archived' | 'completed'): Promise<void> {
  const plan = await db.plans.get(planId)
  if (!plan) return
  if (status === 'active') {
    const actives = await db.plans.where('status').equals('active').toArray()
    for (const other of actives) {
      if (other.id !== planId) await db.plans.put({ ...other, status: 'archived', updatedAt: Date.now() })
    }
  }
  await db.plans.put({ ...plan, status, updatedAt: Date.now() })
  emit('data-changed', { table: 'plans' })
}

export async function deleteFuturePlanTasks(planId: string, fromDate = todayStr()): Promise<void> {
  const tasks = await db.tasks.where('planId').equals(planId).toArray()
  const doomed = tasks.filter((t) => t.date >= fromDate && t.status === 'todo')
  if (doomed.length) {
    await db.tasks.bulkDelete(doomed.map((t) => t.id))
    emit('data-changed', { table: 'tasks' })
  }
}

export function defaultDatePlus(days: number): string {
  return addDays(todayStr(), days)
}
