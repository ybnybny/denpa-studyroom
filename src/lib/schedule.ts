import type { EventOccurrence, ScheduleEvent } from './types'
import { addDays, diffDays, parseDate, rangeDates, todayStr } from './dates'

/** Expand one-off and weekly events into concrete occurrences inside [start, end]. */
export function expandEvents(events: ScheduleEvent[], start: string, end: string): EventOccurrence[] {
  const out: EventOccurrence[] = []
  for (const event of events) {
    if (!event.date) continue
    if (event.repeat !== 'weekly') {
      if (event.date >= start && event.date <= end) {
        out.push({ key: `${event.id}@${event.date}`, event, date: event.date })
      }
      continue
    }
    const last = event.repeatUntil && event.repeatUntil < end ? event.repeatUntil : end
    if (event.date > last) continue
    let cursor = event.date
    if (cursor < start) {
      const delta = diffDays(event.date, start)
      const weeks = Math.ceil(delta / 7)
      cursor = addDays(event.date, weeks * 7)
    }
    let guard = 0
    while (cursor <= last && guard < 120) {
      out.push({ key: `${event.id}@${cursor}`, event, date: cursor })
      cursor = addDays(cursor, 7)
      guard++
    }
  }
  return out.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date)
    if (dateCmp !== 0) return dateCmp
    return (a.event.startTime || '99:99').localeCompare(b.event.startTime || '99:99')
  })
}

export function eventsOnDate(events: ScheduleEvent[], date: string): EventOccurrence[] {
  return expandEvents(events, date, date)
}

export function upcomingOccurrences(events: ScheduleEvent[], fromDate: string, days: number): EventOccurrence[] {
  return expandEvents(events, fromDate, addDays(fromDate, days - 1))
}

export function dateFromAny(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = parseDate(trimmed)
    return Number.isNaN(d.getTime()) ? null : trimmed
  }
  // Accept a few aliases the model might emit despite instructions.
  if (trimmed === '今天' || trimmed === 'today') return todayStr()
  if (trimmed === '明天' || trimmed === 'tomorrow') return addDays(todayStr(), 1)
  if (trimmed === '后天') return addDays(todayStr(), 2)
  if (trimmed === '昨天' || trimmed === 'yesterday') return addDays(todayStr(), -1)
  return null
}

export function normalizeTime(value: unknown, fallback?: string): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return fallback
  const raw = value.trim()
  const match = /^(\d{1,2})[:：](\d{2})$/.exec(raw)
  if (!match) return fallback
  const h = Number(match[1])
  const m = Number(match[2])
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallback
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function recurrenceDates(event: ScheduleEvent, start: string, end: string): string[] {
  return expandEvents([event], start, end).map((o) => o.date)
}

export function eventRangeLabel(start: string, end?: string): string {
  if (!end || start === end) return start
  return `${start} → ${end}`
}

export function upcomingDates(from: string, endDate: string): string[] {
  return rangeDates(from, endDate)
}
