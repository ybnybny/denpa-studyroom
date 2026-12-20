import Dexie, { type Table } from 'dexie'
import type {
  AppExport,
  AppSettings,
  ChatMessage,
  Checkin,
  Conversation,
  DailyClaim,
  FocusSession,
  Memory,
  Note,
  Plan,
  ProblemSet,
  ReviewItem,
  ScheduleEvent,
  SkillNode,
  StudyTask,
} from './types'

export class DenpaDB extends Dexie {
  settings!: Table<AppSettings, string>
  memories!: Table<Memory, string>
  conversations!: Table<Conversation, string>
  messages!: Table<ChatMessage, string>
  schedule!: Table<ScheduleEvent, string>
  tasks!: Table<StudyTask, string>
  checkins!: Table<Checkin, string>
  plans!: Table<Plan, string>
  skills!: Table<SkillNode, string>
  reviewItems!: Table<ReviewItem, string>
  problemSets!: Table<ProblemSet, string>
  notes!: Table<Note, string>
  focusSessions!: Table<FocusSession, string>
  dailyClaims!: Table<DailyClaim, string>

  constructor() {
    super('denpa-studyroom')
    this.version(1).stores({
      settings: 'id',
      memories: 'id, createdAt, kind',
      conversations: 'id, updatedAt, archived, mode, createdAt',
      messages: 'id, conversationId, createdAt, [conversationId+createdAt]',
      schedule: 'id, date, updatedAt, repeat',
      tasks: 'id, date, status, planId, updatedAt, [date+status]',
      checkins: 'id, taskId, date, status, createdAt',
      plans: 'id, status, createdAt, updatedAt',
      skills: 'id, status, subject, updatedAt',
      reviewItems: 'id, dueAt, status, lastReviewedAt, createdAt',
      problemSets: 'id, createdAt, updatedAt',
      notes: 'id, createdAt, updatedAt, sourceConversationId',
      focusSessions: 'id, date, taskId, startedAt',
      dailyClaims: 'id, date, claimedAt',
    })
  }
}

export const db = new DenpaDB()

export const DEFAULT_INTERESTS = [
  '计算机',
  '数学',
  'galgame 写作',
  '歌词',
  '音乐',
  '哲学阅读',
]

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  apiKey: '',
  baseUrl: 'https://api.deepseek.com/anthropic',
  model: 'deepseek-flash',
  thinking: 'low',
  theme: 'system',
  nickname: '旅行者',
  onboarded: false,
  defaultChatMode: 'guide',
  autoNote: true,
  autoAdapt: true,
  gamification: true,
  dailyMinutes: 240,
  daysPerPlan: 14,
  interests: DEFAULT_INTERESTS,
  preferredOjs: ['luogu', 'codeforces', 'acwing'],
  xp: 0,
  unlockedAchievements: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
}

export function uid(prefix = ''): string {
  const raw = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return prefix ? `${prefix}_${raw}` : raw
}

export async function getSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('app')
  if (existing) return { ...DEFAULT_SETTINGS, ...existing }
  const fresh = { ...DEFAULT_SETTINGS, createdAt: Date.now(), updatedAt: Date.now() }
  await db.settings.put(fresh)
  return fresh
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings()
  const next = { ...current, ...patch, id: 'app' as const, updatedAt: Date.now() }
  await db.settings.put(next)
  return next
}

export async function ensureSeedDirections(interests: string[]): Promise<void> {
  const count = await db.skills.count()
  if (count > 0) return
  const now = Date.now()
  const seen = new Set<string>()
  for (const interest of interests.map((s) => s.trim()).filter(Boolean)) {
    const key = interest.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    await db.skills.put({
      id: uid('skill'),
      title: interest,
      subject: '探索',
      level: 0,
      status: 'want',
      evidence: [],
      note: '你提到过这个方向，先放在这里。',
      source: 'seed',
      createdAt: now,
      updatedAt: now,
    })
  }
}

export async function buildExport(): Promise<AppExport> {
  const settings = await getSettings()
  const { apiKey: _apiKey, ...safeSettings } = settings
  const [memories, conversations, messages, schedule, tasks, checkins, plans, skills, reviewItems, problemSets, notes, focusSessions, dailyClaims] =
    await Promise.all([
      db.memories.toArray(),
      db.conversations.toArray(),
      db.messages.toArray(),
      db.schedule.toArray(),
      db.tasks.toArray(),
      db.checkins.toArray(),
      db.plans.toArray(),
      db.skills.toArray(),
      db.reviewItems.toArray(),
      db.problemSets.toArray(),
      db.notes.toArray(),
      db.focusSessions.toArray(),
      db.dailyClaims.toArray(),
    ])
  return {
    app: 'denpa-studyroom',
    version: 1,
    exportedAt: Date.now(),
    settings: safeSettings,
    tables: {
      memories,
      conversations,
      messages,
      schedule,
      tasks,
      checkins,
      plans,
      skills,
      reviewItems,
      problemSets,
      notes,
      focusSessions,
      dailyClaims,
    },
  }
}

export async function importBackup(payload: AppExport, keepExistingKey = true): Promise<void> {
  if (!payload || payload.app !== 'denpa-studyroom' || !payload.tables) {
    throw new Error('这不是电波自习室的备份文件。')
  }
  const current = await getSettings()
  const t = payload.tables
  const safe = {
    memories: Array.isArray(t.memories) ? t.memories : [],
    conversations: Array.isArray(t.conversations) ? t.conversations : [],
    messages: Array.isArray(t.messages) ? t.messages : [],
    schedule: Array.isArray(t.schedule) ? t.schedule : [],
    tasks: Array.isArray(t.tasks) ? t.tasks : [],
    checkins: Array.isArray(t.checkins) ? t.checkins : [],
    plans: Array.isArray(t.plans) ? t.plans : [],
    skills: Array.isArray(t.skills) ? t.skills : [],
    reviewItems: Array.isArray(t.reviewItems) ? t.reviewItems : [],
    problemSets: Array.isArray(t.problemSets) ? t.problemSets : [],
    notes: Array.isArray(t.notes) ? t.notes : [],
    focusSessions: Array.isArray(t.focusSessions) ? t.focusSessions : [],
    dailyClaims: Array.isArray(t.dailyClaims) ? t.dailyClaims : [],
  }
  await db.transaction('rw', [
    db.settings, db.memories, db.conversations, db.messages, db.schedule, db.tasks,
    db.checkins, db.plans, db.skills, db.reviewItems, db.problemSets, db.notes,
    db.focusSessions, db.dailyClaims,
  ], async () => {
    await Promise.all([
      db.memories.clear(), db.conversations.clear(), db.messages.clear(), db.schedule.clear(),
      db.tasks.clear(), db.checkins.clear(), db.plans.clear(), db.skills.clear(),
      db.reviewItems.clear(), db.problemSets.clear(), db.notes.clear(), db.focusSessions.clear(),
      db.dailyClaims.clear(),
    ])
    await Promise.all([
      db.memories.bulkPut(safe.memories),
      db.conversations.bulkPut(safe.conversations),
      db.messages.bulkPut(safe.messages),
      db.schedule.bulkPut(safe.schedule),
      db.tasks.bulkPut(safe.tasks),
      db.checkins.bulkPut(safe.checkins),
      db.plans.bulkPut(safe.plans),
      db.skills.bulkPut(safe.skills),
      db.reviewItems.bulkPut(safe.reviewItems),
      db.problemSets.bulkPut(safe.problemSets),
      db.notes.bulkPut(safe.notes),
      db.focusSessions.bulkPut(safe.focusSessions),
      db.dailyClaims.bulkPut(safe.dailyClaims),
    ])
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...payload.settings,
      id: 'app',
      apiKey: keepExistingKey ? current.apiKey : (payload.settings as AppSettings).apiKey || '',
      updatedAt: Date.now(),
    }
    await db.settings.put(merged)
  })
}

export async function clearAllStudyData(keepKey = true): Promise<void> {
  const current = await getSettings()
  await db.transaction('rw', [
    db.settings, db.memories, db.conversations, db.messages, db.schedule, db.tasks,
    db.checkins, db.plans, db.skills, db.reviewItems, db.problemSets, db.notes,
    db.focusSessions, db.dailyClaims,
  ], async () => {
    await Promise.all([
      db.memories.clear(), db.conversations.clear(), db.messages.clear(), db.schedule.clear(),
      db.tasks.clear(), db.checkins.clear(), db.plans.clear(), db.skills.clear(),
      db.reviewItems.clear(), db.problemSets.clear(), db.notes.clear(), db.focusSessions.clear(),
      db.dailyClaims.clear(),
    ])
    await db.settings.put({
      ...DEFAULT_SETTINGS,
      apiKey: keepKey ? current.apiKey : '',
      baseUrl: current.baseUrl,
      model: current.model,
      theme: current.theme,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
  })
}
