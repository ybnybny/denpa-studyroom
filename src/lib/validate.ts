import type { TaskKind } from './types'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {}
}

export function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return fallback
}

export function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const n = Number(value.replace(/[^\d.-]/g, ''))
    if (Number.isFinite(n)) return n
  }
  return fallback
}

export function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : []
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

export function cleanText(value: unknown, maxLength = 4000): string {
  return asString(value)
    .replace(/\r\n/g, '\n')
    // A rare model glitch: a stray printf-style placeholder before Chinese text.
    .replace(/%s(?=[\u4e00-\u9fff])/g, '')
    .replace(/\uFFFD/g, '')
    .trim()
    .slice(0, maxLength)
}

export function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return value === 'true' || value === '1'
  return fallback
}

export const TASK_KINDS: TaskKind[] = ['learn', 'practice', 'review', 'project', 'read', 'write', 'exercise', 'schedule', 'custom']

export function normalizeTaskKind(value: unknown): TaskKind {
  const raw = asString(value).toLowerCase()
  if (TASK_KINDS.includes(raw as TaskKind)) return raw as TaskKind
  if (/练|题|做|写代码|编程/.test(raw)) return 'practice'
  if (/读|看|阅读|教材|文档/.test(raw)) return 'read'
  if (/复习|回顾|总结|整理/.test(raw)) return 'review'
  if (/项目|作品|产出|写|创作/.test(raw)) return 'write'
  if (/学|课|听/.test(raw)) return 'learn'
  return 'learn'
}

export function safeUrl(value: unknown): string | undefined {
  const raw = asString(value).trim()
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return url.toString()
  } catch {
    return undefined
  }
}

export function uniqueStrings(values: unknown, max = 8, maxLength = 120): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of asArray(values)) {
    const text = cleanText(raw, maxLength)
    if (!text) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text)
    if (out.length >= max) break
  }
  return out
}
