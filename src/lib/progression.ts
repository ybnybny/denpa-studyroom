import { db, getSettings, updateSettings } from './db'
import { addDays, todayStr } from './dates'
import { emit } from './bus'
import {
  ACHIEVEMENTS,
  DAILY_QUESTS,
  LEVELS,
  type AchievementDef,
} from '../data/content'
import type { AppSettings, DayActivity, FocusSession } from './types'

export interface LevelInfo {
  level: number
  title: string
  currentXp: number
  levelSpan: number
  progress: number
  xp: number
}

export const XP_PER_LEVEL = 100

export function levelInfo(xp: number): LevelInfo {
  const safe = Math.max(0, Math.floor(xp || 0))
  const level = Math.min(LEVELS.length, Math.floor(safe / XP_PER_LEVEL) + 1)
  const def = LEVELS[level - 1] || LEVELS[LEVELS.length - 1]
  const currentXp = level >= LEVELS.length ? XP_PER_LEVEL : safe - (level - 1) * XP_PER_LEVEL
  return {
    level,
    title: def.title,
    currentXp: Math.max(0, Math.min(XP_PER_LEVEL, currentXp)),
    levelSpan: XP_PER_LEVEL,
    progress: level >= LEVELS.length ? 1 : Math.max(0, Math.min(1, currentXp / XP_PER_LEVEL)),
    xp: safe,
  }
}

export async function awardXp(amount: number, reason?: string): Promise<{
  xp: number
  leveledUp: boolean
  level: number
  title: string
}> {
  if (!Number.isFinite(amount) || amount === 0) {
    const settings = await getSettings()
    const info = levelInfo(settings.xp)
    return { xp: settings.xp, leveledUp: false, level: info.level, title: info.title }
  }
  const settings = await getSettings()
  const oldInfo = levelInfo(settings.xp)
  const xp = Math.max(0, settings.xp + Math.round(amount))
  const newInfo = levelInfo(xp)
  await updateSettings({ xp })
  const leveledUp = newInfo.level > oldInfo.level
  emit('xp', {
    amount: Math.round(amount),
    reason,
    xp,
    leveledUp,
    level: newInfo.level,
    title: newInfo.title,
  })
  await checkAchievements()
  return { xp, leveledUp, level: newInfo.level, title: newInfo.title }
}

export interface Stats {
  tasksDone: number
  tasksPartial: number
  focusMinutes: number
  focusSessions: number
  notes: number
  reviewReps: number
  reviewItems: number
  gradings: number
  plans: number
  exercises: number
  exerciseDone: number
  ojDone: number
  conversations: number
  chatMessages: number
  currentStreak: number
  longestStreak: number
  level: number
  xp: number
}

function datesFromTimestamps(values: number[]): string[] {
  return values.map((ts) => todayStr(new Date(ts)))
}

export async function getActivityDates(): Promise<Set<string>> {
  const [checkins, focus, notes, messages, reviewItems] = await Promise.all([
    db.checkins.toArray(),
    db.focusSessions.toArray(),
    db.notes.toArray(),
    db.messages.filter((m) => !!m.grading).toArray(),
    db.reviewItems.toArray(),
  ])
  const dates = new Set<string>()
  for (const c of checkins) {
    if (c.status === 'done' || c.status === 'partial') dates.add(c.date)
  }
  for (const f of focus) {
    if (f.minutes >= 10) dates.add(f.date)
  }
  for (const n of notes) dates.add(todayStr(new Date(n.createdAt)))
  for (const m of messages) dates.add(todayStr(new Date(m.createdAt)))
  for (const r of reviewItems) {
    if (r.lastReviewedAt) dates.add(todayStr(new Date(r.lastReviewedAt)))
  }
  return dates
}

export function computeStreaks(dates: Set<string>, today = todayStr()): { current: number; longest: number } {
  if (dates.size === 0) return { current: 0, longest: 0 }
  let current = 0
  let cursor = dates.has(today) ? today : addDays(today, -1)
  while (dates.has(cursor)) {
    current++
    cursor = addDays(cursor, -1)
  }
  const sorted = [...dates].sort()
  let longest = 0
  let run = 0
  let prev: string | undefined
  for (const date of sorted) {
    if (prev && addDays(prev, 1) === date) run++
    else run = 1
    longest = Math.max(longest, run)
    prev = date
  }
  return { current, longest }
}

export async function getStats(): Promise<Stats> {
  const settings = await getSettings()
  const [tasks, focus, notes, reviewItems, plans, sets, messages, conversations, dates] = await Promise.all([
    db.tasks.toArray(),
    db.focusSessions.toArray(),
    db.notes.toArray(),
    db.reviewItems.toArray(),
    db.plans.toArray(),
    db.problemSets.toArray(),
    db.messages.toArray(),
    db.conversations.toArray(),
    getActivityDates(),
  ])
  const tasksDone = tasks.filter((t) => t.status === 'done').length
  const tasksPartial = tasks.filter((t) => t.status === 'partial').length
  const focusMinutes = focus.reduce((n, f) => n + f.minutes, 0)
  const reviewReps = reviewItems.reduce((n, r) => n + (r.reps || 0), 0)
  const gradings = messages.filter((m) => !!m.grading).length
  const ojDone = sets.reduce((n, s) => n + s.problems.filter((p) => p.source === 'oj' && p.status === 'done').length, 0)
  const exerciseDone = sets.reduce((n, s) => n + s.problems.filter((p) => p.status === 'done').length, 0)
  const chatMessages = messages.filter((m) => m.role === 'user').length
  const streaks = computeStreaks(dates)
  const info = levelInfo(settings.xp)
  return {
    tasksDone,
    tasksPartial,
    focusMinutes,
    focusSessions: focus.length,
    notes: notes.length,
    reviewReps,
    reviewItems: reviewItems.length,
    gradings,
    plans: plans.length,
    exercises: sets.length,
    exerciseDone,
    ojDone,
    conversations: conversations.length,
    chatMessages,
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
    level: info.level,
    xp: settings.xp,
  }
}

export async function checkAchievements(): Promise<AchievementDef[]> {
  const [settings, stats] = await Promise.all([getSettings(), getStats()])
  const unlocked = new Set(settings.unlockedAchievements || [])
  const earned: AchievementDef[] = []
  for (const achievement of ACHIEVEMENTS) {
    if (unlocked.has(achievement.id)) continue
    let ok = false
    switch (achievement.condition) {
      case 'first_task': ok = stats.tasksDone >= 1; break
      case 'tasks_10': ok = stats.tasksDone >= 10; break
      case 'streak_3': ok = stats.longestStreak >= 3; break
      case 'streak_7': ok = stats.longestStreak >= 7; break
      case 'focus_first': ok = stats.focusSessions >= 1; break
      case 'focus_300': ok = stats.focusMinutes >= 300; break
      case 'note_first': ok = stats.notes >= 1; break
      case 'grade_first': ok = stats.gradings >= 1; break
      case 'review_first': ok = stats.reviewReps >= 1; break
      case 'plan_first': ok = stats.plans >= 1; break
      case 'exercise_first': ok = stats.exerciseDone >= 1; break
      case 'level_5': ok = stats.level >= 5; break
      case 'oj_first': ok = stats.ojDone >= 1; break
      case 'chat_30': ok = stats.chatMessages >= 30; break
      default: ok = false
    }
    if (ok) earned.push(achievement)
  }
  if (earned.length > 0) {
    await updateSettings({ unlockedAchievements: [...unlocked, ...earned.map((a) => a.id)] })
    for (const achievement of earned) {
      emit('achievement', { id: achievement.id, title: achievement.title })
    }
  }
  return earned
}

export interface DailyQuestState {
  id: string
  title: string
  progress: number
  target: number
  done: boolean
}

export interface DailyState {
  today: string
  quests: DailyQuestState[]
  allDone: boolean
  claimed: boolean
  claimDate?: string
  streak: number
  longestStreak: number
  focusMinutes: number
  tasksDone: number
  outputCount: number
}

export async function getDailyState(): Promise<DailyState> {
  const today = todayStr()
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const startTs = start.getTime()
  const [checkins, focus, notes, sets, messages, items, claims, dates] = await Promise.all([
    db.checkins.where('date').equals(today).toArray(),
    db.focusSessions.where('date').equals(today).toArray(),
    db.notes.where('createdAt').aboveOrEqual(startTs).toArray(),
    db.problemSets.where('createdAt').aboveOrEqual(startTs).toArray(),
    db.messages.where('createdAt').aboveOrEqual(startTs).toArray(),
    db.reviewItems.toArray(),
    db.dailyClaims.toArray(),
    getActivityDates(),
  ])
  const doneCheckins = checkins.filter((c) => c.status === 'done' || c.status === 'partial')
  const tasksDone = new Set(doneCheckins.map((c) => c.taskId)).size
  const focusMinutes = focus.reduce((n, f) => n + f.minutes, 0)
  const reviewRepsToday = items.filter((r) => r.lastReviewedAt && r.lastReviewedAt >= startTs && (r.reps || 0) > 0).length
  const chatToday = messages.filter((m) => m.role === 'user').length
  const gradingToday = messages.filter((m) => !!m.grading).length
  const outputCount = chatToday + reviewRepsToday + notes.length + gradingToday + sets.length
  const quests: DailyQuestState[] = DAILY_QUESTS.map((q) => {
    let progress = 0
    if (q.id === 'task') progress = Math.min(q.target, tasksDone)
    if (q.id === 'focus') progress = Math.min(q.target, focusMinutes)
    if (q.id === 'output') progress = Math.min(q.target, outputCount)
    return { id: q.id, title: q.title, progress, target: q.target, done: progress >= q.target }
  })
  const allDone = quests.every((q) => q.done)
  const claim = claims.find((c) => c.date === today)
  const streaks = computeStreaks(dates)
  return {
    today,
    quests,
    allDone,
    claimed: !!claim,
    claimDate: claim?.date,
    streak: streaks.current,
    longestStreak: streaks.longest,
    focusMinutes,
    tasksDone,
    outputCount,
  }
}

export async function claimDailyReward(): Promise<{ xp: number; leveledUp: boolean }> {
  const today = todayStr()
  const existing = await db.dailyClaims.get(today)
  if (existing) {
    throw new Error('今天的奖励已经领取过了。')
  }
  const state = await getDailyState()
  if (!state.allDone) throw new Error('还有每日目标没有完成。')
  const xp = 20
  const result = await awardXp(xp, '每日目标')
  await db.dailyClaims.put({ id: today, date: today, claimedAt: Date.now(), itemId: 'xp', xp })
  return { xp, leveledUp: result.leveledUp }
}

export async function getActivityOverview(days = 28): Promise<DayActivity[]> {
  const today = todayStr()
  const start = addDays(today, -(days - 1))
  const startTs = new Date(`${start}T00:00:00`).getTime()
  const [checkins, focus, messages, notes, items] = await Promise.all([
    db.checkins.toArray(),
    db.focusSessions.toArray(),
    db.messages.where('createdAt').aboveOrEqual(startTs).toArray(),
    db.notes.where('createdAt').aboveOrEqual(startTs).toArray(),
    db.reviewItems.toArray(),
  ])
  const map = new Map<string, DayActivity>()
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i)
    map.set(date, { date, tasks: 0, focusMinutes: 0, reviews: 0, chat: 0, notes: 0 })
  }
  for (const c of checkins) {
    if (c.status !== 'done' && c.status !== 'partial') continue
    const row = map.get(c.date)
    if (row) row.tasks++
  }
  for (const f of focus) {
    const row = map.get(f.date)
    if (row) row.focusMinutes += f.minutes
  }
  for (const m of messages) {
    const row = map.get(todayStr(new Date(m.createdAt)))
    if (row && m.role === 'user') row.chat++
  }
  for (const n of notes) {
    const row = map.get(todayStr(new Date(n.createdAt)))
    if (row) row.notes++
  }
  for (const r of items) {
    if (r.lastReviewedAt && r.lastReviewedAt >= startTs) {
      const row = map.get(todayStr(new Date(r.lastReviewedAt)))
      if (row) row.reviews++
    }
  }
  return [...map.values()]
}

export async function recordFocusSession(input: {
  taskId?: string
  minutes: number
  startedAt: number
  endedAt: number
  resetCount?: number
}): Promise<{ session: FocusSession; leveledUp: boolean }> {
  const minutes = Math.max(1, Math.round(input.minutes))
  const xp = minutes
  const session: FocusSession = {
    id: `focus_${input.startedAt}_${Math.random().toString(36).slice(2, 7)}`,
    taskId: input.taskId,
    date: todayStr(new Date(input.endedAt)),
    minutes,
    xp,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    resetCount: input.resetCount || 0,
  }
  await db.focusSessions.put(session)
  const result = await awardXp(xp, '专注')
  emit('data-changed', { table: 'focusSessions' })
  return { session, leveledUp: result.leveledUp }
}

export function xpToNextLevel(settings: AppSettings): number {
  const info = levelInfo(settings.xp)
  return info.level >= LEVELS.length ? 0 : XP_PER_LEVEL - info.currentXp
}
