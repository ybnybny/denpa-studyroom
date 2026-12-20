import { db, getSettings } from './db'
import { expandEvents } from './schedule'
import { addDays, currentFullDate, timeStr, todayStr, weekdayCN, timezoneName } from './dates'
import type { AppSettings, ChatContext, Checkin, Plan, StudyTask } from './types'

export async function activePlan(): Promise<Plan | undefined> {
  const plans = await db.plans.where('status').equals('active').sortBy('createdAt')
  return plans.at(-1)
}

export async function getChatContext(settingsArg?: AppSettings): Promise<ChatContext> {
  const settings = settingsArg ?? await getSettings()
  const today = todayStr()
  const horizon = addDays(today, 14)
  const [memories, active, events, allTasks, checkins, weakItems, skills, notes] = await Promise.all([
    db.memories.orderBy('createdAt').toArray(),
    activePlan(),
    db.schedule.toArray(),
    db.tasks.where('date').between(today, horizon, true, true).toArray(),
    db.checkins.orderBy('createdAt').reverse().limit(14).toArray(),
    db.reviewItems.where('status').equals('active').toArray(),
    db.skills.toArray(),
    db.notes.orderBy('updatedAt').reverse().limit(5).toArray(),
  ])
  const taskMap = new Map((await db.tasks.toArray()).map((t) => [t.id, t]))
  const todayTasks = allTasks.filter((t) => t.date === today)
  const upcomingTasks = allTasks.filter((t) => t.date >= today && t.date <= horizon)
  const occurrences = expandEvents(events, today, horizon)
  const todayEvents = occurrences.filter((o) => o.date === today).map((o) => o.event)
  const recentCheckins = checkins.map((c) => ({ ...c, taskTitle: taskMap.get(c.taskId)?.title }))
  const tagCounts = new Map<string, number>()
  for (const item of weakItems) {
    const weight = 1 + (item.lapses || 0) * 2 + (item.reps > 0 && item.lastReviewedAt ? 0 : 0)
    for (const tag of item.tags || []) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + weight)
    }
  }
  const weakTags = [...tagCounts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
  const overdue = await db.tasks.where('status').equals('todo').filter((t) => t.date < today).toArray()
  const todayTasksWithOverdue: StudyTask[] = [
    ...overdue.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4),
    ...todayTasks,
  ]
  return {
    today,
    now: timeStr(),
    timezone: timezoneName(),
    weekday: weekdayCN(today),
    settings,
    memories,
    activePlan: active,
    todayTasks: todayTasksWithOverdue,
    todayEvents,
    upcomingEvents: occurrences,
    upcomingTasks,
    recentCheckins,
    weakTags,
    skills,
    recentNotes: notes,
  }
}

export function contextDateLine(ctx: ChatContext): string {
  return `现在是 ${currentFullDate()} ${ctx.now}（${ctx.timezone}）。今天日期是 ${ctx.today}，${ctx.weekday}。`
}

export function renderPlanSummary(plan?: Plan): string {
  if (!plan) return '当前没有进行中的学习规划。'
  const total = plan.daysPlan.reduce((n, d) => n + d.tasks.length, 0)
  const current = plan.daysPlan.find((d) => d.date >= todayStr()) || plan.daysPlan.at(-1)
  const lines = [
    `规划：《${plan.title}》`,
    `目标：${plan.goal}`,
    `周期：${plan.startDate} → ${plan.endDate}，每天约 ${plan.minutesPerDay} 分钟，共 ${plan.daysPlan.length} 天 / ${total} 个任务。`,
    `当前阶段：${plan.phases?.[current?.phase ?? 0]?.title || '进行中'}`,
  ]
  if (current) {
    lines.push(`最近的安排（${current.date}，${current.focus}）：` + current.tasks.map((t) => `「${t.title}」${t.minutes}分钟，验收：${t.acceptance}`).join('；'))
  }
  return lines.join('\n')
}

export function renderContext(ctx: ChatContext): string {
  const out: string[] = []
  out.push(contextDateLine(ctx))
  const s = ctx.settings
  out.push(`用户称呼：${s.nickname || '旅行者'}。`)
  if (s.interests?.length) out.push(`用户兴趣/方向：${s.interests.join('、')}。`)
  out.push(`用户偏好：讨厌 AI 腔和过度 Markdown；阅读能力偏弱；喜欢具体、短句、可执行；希望高强度学习，不要劝退；注意力容易散；遇到权威资料可以给链接和阅读任务，不必长篇复述。`)
  if (ctx.memories.length) {
    out.push('用户明确要求记住的事：')
    for (const memory of ctx.memories.slice(-14)) out.push(`- ${memory.text}`)
  }
  out.push(renderPlanSummary(ctx.activePlan))
  if (ctx.todayEvents.length) {
    out.push('今天的固定日程：' + ctx.todayEvents.map((e) => `${e.startTime || '全天'} ${e.title}${e.endTime ? `-${e.endTime}` : ''}（id:${e.id}）`).join('；'))
  } else {
    out.push('今天没有固定日程。')
  }
  const upcoming = ctx.upcomingEvents.slice(0, 30)
  if (upcoming.length) {
    out.push('未来 14 天日程（改日程时用这些 id）：')
    for (const o of upcoming) {
      out.push(`- ${o.date} ${o.event.startTime || '全天'}${o.event.endTime ? '-' + o.event.endTime : ''} ${o.event.title}（id:${o.event.id}${o.event.repeat === 'weekly' ? '，每周重复' : ''}）`)
    }
  }
  const todayTasks = ctx.todayTasks.slice(0, 12)
  if (todayTasks.length) {
    out.push('今天及欠着的任务：')
    for (const t of todayTasks) {
      out.push(`- [${t.status}] ${t.date} ${t.title}（${t.minutes}分钟，验收：${t.acceptance}，id:${t.id}）`)
    }
  } else {
    out.push('今天还没有可打卡任务。')
  }
  const futureTasks = ctx.upcomingTasks.filter((t) => t.date > ctx.today).slice(0, 12)
  if (futureTasks.length) {
    out.push('接下来几天的任务（仅供了解，不要重复安排）：' + futureTasks.map((t) => `${t.date} ${t.title}`).join('；'))
  }
  if (ctx.recentCheckins.length) {
    out.push('最近的打卡结果（新→旧）：')
    for (const c of ctx.recentCheckins.slice(0, 8)) {
      const status = c.status === 'done' ? '做完了' : c.status === 'partial' ? '只做了一半' : '没做'
      out.push(`- ${c.date} 《${c.taskTitle || '任务'}》${status}${c.difficulty ? `，难度${c.difficulty}/5` : ''}${c.note ? `，备注：${c.note}` : ''}`)
    }
  }
  if (ctx.weakTags.length) {
    out.push('当前薄弱/常错标签：' + ctx.weakTags.map((w) => w.tag).join('、') + '。')
  }
  const skills = ctx.skills.filter((k) => k.status === 'learning' || k.status === 'solid' || k.status === 'exploring').slice(0, 18)
  if (skills.length) {
    out.push('技能栈摘要：' + skills.map((k) => `${k.title}(${k.status === 'solid' ? '已站稳' : k.status === 'learning' ? '学习中' : '探索中'}${k.level ? ' Lv' + k.level : ''})`).join('、'))
  }
  if (ctx.recentNotes.length) {
    out.push('最近的笔记：' + ctx.recentNotes.map((n) => `《${n.title}》`).join('、'))
  }
  return out.join('\n')
}
