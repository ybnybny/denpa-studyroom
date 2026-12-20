// 自习室 — all persistent data shapes live here.
// Keep this file free of runtime imports so every module can share it.

export type ThemeMode = 'light' | 'dark' | 'system'
export type ChatMode = 'guide' | 'direct' | 'grade'
export type ThinkingLevel = 'off' | 'low' | 'high'
export type TaskStatus = 'todo' | 'done' | 'partial' | 'skipped'
export type TaskKind =
  | 'learn'
  | 'practice'
  | 'review'
  | 'project'
  | 'read'
  | 'write'
  | 'exercise'
  | 'schedule'
  | 'custom'
export type PlanStatus = 'active' | 'archived' | 'completed'
export type SkillStatus = 'want' | 'exploring' | 'learning' | 'solid'
export type OjId = 'luogu' | 'codeforces' | 'atcoder' | 'acwing' | 'leetcode' | 'nowcoder' | 'loj'
export type ReviewGrade = 'again' | 'hard' | 'good'

export interface SyncConfig {
  enabled: boolean
  provider?: 'gist'
  gistId?: string
  token?: string
  key: string
  deviceId: string
  lastSyncAt?: number
  lastRemoteAt?: number
  dirty?: boolean
  conflict?: boolean
}

export interface AppSettings {
  id: 'app'
  apiKey: string
  baseUrl: string
  model: 'deepseek-flash' | 'deepseek-v4-pro'
  thinking: ThinkingLevel
  theme: ThemeMode
  nickname: string
  onboarded: boolean
  defaultChatMode: 'guide' | 'direct'
  autoNote: boolean
  autoAdapt: boolean
  gamification: boolean
  dailyMinutes: number
  daysPerPlan: number
  interests: string[]
  preferredOjs: OjId[]
  sync?: SyncConfig
  xp: number
  unlockedAchievements: string[]
  createdAt: number
  updatedAt: number
}

export interface Memory {
  id: string
  text: string
  kind: 'preference' | 'fact' | 'goal' | 'style'
  createdAt: number
  source?: string
}

export interface BranchContext {
  sourceConversationId: string
  sourceConversationTitle: string
  sourceMessageId: string
  selectedText: string
  wholeMessage: boolean
  createdAt: number
}

export interface SeedMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface Conversation {
  id: string
  title: string
  mode: ChatMode
  createdAt: number
  updatedAt: number
  archived: boolean
  archivedAt?: number
  branch?: BranchContext
  branchSeed?: SeedMessage[]
  lastMessage?: string
  messageCount: number
  messagesSinceNote: number
  noteCount: number
  pinned?: boolean
}

export interface ImageAttachment {
  id: string
  dataUrl: string
  name?: string
  width?: number
  height?: number
  bytes?: number
}

export interface ToolUndo {
  kind: 'schedule' | 'tasks' | 'plan' | 'exercise'
  before: unknown
  createdIds?: string[]
  deletedIds?: string[]
  updated?: { id: string; before: unknown }[]
  planId?: string
  taskIds?: string[]
}

export interface ToolEvent {
  id: string
  name: string
  input: unknown
  result?: unknown
  status: 'running' | 'ok' | 'error' | 'skipped'
  error?: string
  summary?: string
  undo?: ToolUndo
  createdAt: number
}

export interface GradingProblem {
  label: string
  verdict: 'correct' | 'partial' | 'wrong' | 'unclear'
  yourAnswer?: string
  correctAnswer?: string
  issue?: string
  fix?: string
}

export interface GradingResult {
  subject: string
  title: string
  overall: string
  score?: { earned: number; total: number } | null
  confidence: 'high' | 'medium' | 'low'
  problems: GradingProblem[]
  summary: string
  weakPoints: { topic: string; explanation: string }[]
  next: string[]
  reviewAdded?: number
}

export interface UsageInfo {
  input?: number
  output?: number
  cacheRead?: number
}

export interface ChatMessage {
  id: string
  conversationId: string
  role: 'user' | 'assistant'
  content: string
  mode?: ChatMode
  kind?: 'text' | 'grading' | 'error'
  attachments?: ImageAttachment[]
  toolEvents?: ToolEvent[]
  grading?: GradingResult
  usage?: UsageInfo
  error?: string
  model?: string
  createdAt: number
}

export type ScheduleCategory = 'study' | 'class' | 'exam' | 'life' | 'other'

export interface ScheduleEvent {
  id: string
  title: string
  date: string // YYYY-MM-DD, first occurrence
  startTime?: string // HH:mm
  endTime?: string
  note?: string
  category: ScheduleCategory
  repeat: 'none' | 'weekly'
  repeatUntil?: string
  source: 'manual' | 'chat'
  createdAt: number
  updatedAt: number
}

export interface EventOccurrence {
  key: string
  event: ScheduleEvent
  date: string
}

export interface StudyTask {
  id: string
  title: string
  detail?: string
  acceptance: string
  date: string
  minutes: number
  kind: TaskKind
  status: TaskStatus
  xp: number
  planId?: string
  planPhase?: number
  scheduleEventId?: string
  source: 'plan' | 'manual' | 'chat' | 'today' | 'exercise'
  difficulty?: 1 | 2 | 3 | 4 | 5
  note?: string
  createdAt: number
  updatedAt: number
  completedAt?: number
}

export interface Checkin {
  id: string
  taskId: string
  date: string
  status: 'done' | 'partial' | 'skipped'
  difficulty?: 1 | 2 | 3 | 4 | 5
  note?: string
  minutes?: number
  createdAt: number
  updatedAt: number
}

export interface PlanResource {
  title: string
  url?: string
  type?: string
  note?: string
}

export interface PlanPhase {
  title: string
  goal: string
  outcomes: string[]
  resources: PlanResource[]
}

export interface PlanTaskSpec {
  title: string
  minutes: number
  acceptance: string
  kind: TaskKind
}

export interface PlanDay {
  date: string
  phase: number
  focus: string
  tasks: PlanTaskSpec[]
}

export interface Checkpoint {
  date: string
  criteria: string
}

export interface AdaptationUndo {
  days: PlanDay[]
  endDate: string
  resources?: PlanPhase[]
}

export interface AdaptationLog {
  id: string
  at: number
  trigger: 'auto' | 'manual'
  summary: string
  adjustments: string[]
  reason?: string
  undo?: AdaptationUndo
}

export interface Plan {
  id: string
  title: string
  goal: string
  subject: string
  summary: string
  startDate: string
  endDate: string
  minutesPerDay: number
  days: number
  level: string
  status: PlanStatus
  phases: PlanPhase[]
  daysPlan: PlanDay[]
  checkpoints: Checkpoint[]
  adaptationLog: AdaptationLog[]
  createdAt: number
  updatedAt: number
}

export interface SkillNode {
  id: string
  title: string
  subject: string
  level: number // 0..5
  status: SkillStatus
  evidence: string[]
  note?: string
  source: 'seed' | 'ai' | 'manual'
  createdAt: number
  updatedAt: number
}

export interface ReviewItem {
  id: string
  question: string
  answer: string
  explanation?: string
  subject?: string
  tags: string[]
  source: 'grading' | 'exercise' | 'checkin' | 'ai' | 'manual' | 'note'
  sourceId?: string
  dueAt: number
  intervalDays: number
  ease: number
  reps: number
  lapses: number
  lastReviewedAt?: number
  createdAt: number
  status: 'active' | 'suspended'
}

export interface Problem {
  id: string
  title: string
  source: 'ai' | 'oj'
  oj?: string
  url?: string
  statement?: string
  hint?: string
  why?: string
  answer?: string
  explanation?: string
  difficulty?: string
  tags?: string[]
  status: 'todo' | 'done' | 'stuck'
  rewarded?: boolean
  note?: string
}

export interface ProblemSet {
  id: string
  title: string
  topic: string
  subject?: string
  source: 'ai' | 'oj'
  difficulty: string
  problems: Problem[]
  taskId?: string
  createdAt: number
  updatedAt: number
  xpAwarded: boolean
}

export interface Note {
  id: string
  title: string
  subject?: string
  content: string
  tags: string[]
  sourceConversationId?: string
  sourceConversationTitle?: string
  auto: boolean
  createdAt: number
  updatedAt: number
}

export interface FocusSession {
  id: string
  taskId?: string
  date: string
  minutes: number
  xp: number
  startedAt: number
  endedAt: number
  resetCount: number
}

export interface DailyClaim {
  id: string // date
  date: string
  claimedAt: number
  itemId: string
  xp: number
}

export interface DayActivity {
  date: string
  tasks: number
  focusMinutes: number
  reviews: number
  chat: number
  notes: number
}

export interface ChatContext {
  today: string
  now: string
  timezone: string
  weekday: string
  settings: AppSettings
  memories: Memory[]
  activePlan?: Plan
  todayTasks: StudyTask[]
  todayEvents: ScheduleEvent[]
  upcomingEvents: EventOccurrence[]
  upcomingTasks: StudyTask[]
  recentCheckins: (Checkin & { taskTitle?: string })[]
  weakTags: { tag: string; count: number }[]
  skills: SkillNode[]
  recentNotes: Note[]
}

export interface AppExport {
  app: 'denpa-studyroom'
  version: 1
  exportedAt: number
  settings: Omit<AppSettings, 'apiKey'>
  tables: {
    memories: Memory[]
    conversations: Conversation[]
    messages: ChatMessage[]
    schedule: ScheduleEvent[]
    tasks: StudyTask[]
    checkins: Checkin[]
    plans: Plan[]
    skills: SkillNode[]
    reviewItems: ReviewItem[]
    problemSets: ProblemSet[]
    notes: Note[]
    focusSessions: FocusSession[]
    dailyClaims: DailyClaim[]
  }
}
