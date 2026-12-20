import { db } from './db'
import { awardXp, checkAchievements } from './progression'
import { emit, toast } from './bus'
import type { ReviewGrade, ReviewItem } from './types'

const DAY = 24 * 60 * 60 * 1000

export interface ReviewResult {
  item: ReviewItem
  xp: number
  nextDueAt: number
}

export async function gradeReview(itemId: string, grade: ReviewGrade): Promise<ReviewResult | null> {
  const item = await db.reviewItems.get(itemId)
  if (!item) return null
  const now = Date.now()
  let intervalDays = item.intervalDays || 0
  let ease = item.ease || 2.3
  let reps = item.reps || 0
  let lapses = item.lapses || 0
  let dueAt: number
  let xp = 2
  if (grade === 'again') {
    lapses += 1
    reps += 1
    intervalDays = 0
    ease = Math.max(1.3, ease - 0.2)
    dueAt = now + 10 * 60 * 1000
    xp = 2
  } else if (grade === 'hard') {
    reps += 1
    intervalDays = 1
    ease = Math.max(1.3, ease - 0.05)
    dueAt = now + DAY
    xp = 4
  } else {
    reps += 1
    if (reps === 1) intervalDays = 1
    else if (reps === 2) intervalDays = 3
    else if (reps === 3) intervalDays = 7
    else intervalDays = Math.max(1, Math.round((intervalDays || 1) * ease))
    ease = Math.min(3, ease + 0.05)
    dueAt = now + intervalDays * DAY
    xp = 5
  }
  const next: ReviewItem = {
    ...item,
    intervalDays,
    ease,
    reps,
    lapses,
    dueAt,
    lastReviewedAt: now,
    status: 'active',
  }
  await db.reviewItems.put(next)
  const result = await awardXp(xp, grade === 'again' ? '复习（没记住）' : '复习')
  void result
  await checkAchievements()
  emit('data-changed', { table: 'reviewItems' })
  return { item: next, xp, nextDueAt: dueAt }
}

export async function deleteReviewItem(id: string): Promise<void> {
  await db.reviewItems.delete(id)
  emit('data-changed', { table: 'reviewItems' })
}

export async function setReviewSuspended(id: string, suspended: boolean): Promise<void> {
  await db.reviewItems.update(id, { status: suspended ? 'suspended' : 'active' })
  emit('data-changed', { table: 'reviewItems' })
}

export async function resetReviewItem(id: string): Promise<void> {
  const item = await db.reviewItems.get(id)
  if (!item) return
  await db.reviewItems.put({
    ...item,
    dueAt: Date.now(),
    intervalDays: 0,
    ease: 2.3,
    reps: 0,
    lapses: 0,
    lastReviewedAt: undefined,
    status: 'active',
  })
  emit('data-changed', { table: 'reviewItems' })
}

export async function countDueReviews(): Promise<number> {
  const now = Date.now()
  const rows = await db.reviewItems.where('status').equals('active').toArray()
  return rows.filter((r) => r.dueAt <= now).length
}

export function dueLabel(dueAt: number): string {
  const now = Date.now()
  if (dueAt <= now) return '到期'
  const diff = dueAt - now
  if (diff < 60 * 60 * 1000) return `${Math.max(1, Math.round(diff / 60000))} 分钟后`
  if (diff < DAY) return `${Math.round(diff / 3600000)} 小时后`
  return `${Math.round(diff / DAY)} 天后`
}

export function reviewSourceLabel(source: ReviewItem['source']): string {
  switch (source) {
    case 'grading': return '作业批改'
    case 'exercise': return '习题'
    case 'checkin': return '打卡'
    case 'ai': return 'AI 出题'
    case 'manual': return '手动'
    case 'note': return '笔记'
    default: return '复习'
  }
}

export function notifyReviewDone(grade: ReviewGrade): void {
  if (grade === 'again') toast('没关系。10 分钟后再来一次。', 'info')
  else if (grade === 'hard') toast('记下了。明天再见它一次。', 'success')
  else toast('记得很稳。下次见它的时间往后挪了。', 'success')
}
