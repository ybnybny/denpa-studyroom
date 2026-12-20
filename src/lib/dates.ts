// Local-time date helpers. All date strings are YYYY-MM-DD in the user's current zone.

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function todayStr(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function timeStr(d = new Date()): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function parseDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0)
}

export function validDateStr(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseDate(value).getTime())
}

export function addDays(dateStr: string, n: number): string {
  const d = parseDate(dateStr)
  d.setDate(d.getDate() + n)
  return todayStr(d)
}

export function diffDays(from: string, to: string): number {
  const a = parseDate(from).getTime()
  const b = parseDate(to).getTime()
  return Math.round((b - a) / 86_400_000)
}

export function weekdayCN(dateStr: string): string {
  return WEEKDAYS[parseDate(dateStr).getDay()]
}

export function weekdayShort(dateStr: string): string {
  return WEEKDAYS[parseDate(dateStr).getDay()].replace('周', '')
}

export function formatCN(dateStr: string, withWeekday = true): string {
  const d = parseDate(dateStr)
  const base = `${d.getMonth() + 1}月${d.getDate()}日`
  return withWeekday ? `${base} ${weekdayCN(dateStr)}` : base
}

export function formatShortCN(dateStr: string): string {
  const d = parseDate(dateStr)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

export function monthLabel(dateStr: string): string {
  const d = parseDate(dateStr)
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
}

export function relativeDayLabel(dateStr: string, today = todayStr()): string {
  const delta = diffDays(today, dateStr)
  if (delta === 0) return '今天'
  if (delta === 1) return '明天'
  if (delta === -1) return '昨天'
  if (delta === 2) return '后天'
  if (delta === -2) return '前天'
  return formatCN(dateStr, false)
}

export function startOfWeek(dateStr: string): string {
  const d = parseDate(dateStr)
  const day = d.getDay()
  const offset = day === 0 ? -6 : 1 - day // Monday first
  d.setDate(d.getDate() + offset)
  return todayStr(d)
}

export function weekDates(anchor: string): string[] {
  const start = startOfWeek(anchor)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function rangeDates(start: string, end: string): string[] {
  if (!validDateStr(start) || !validDateStr(end)) return []
  const total = diffDays(start, end)
  if (total < 0) return []
  return Array.from({ length: Math.min(total + 1, 370) }, (_, i) => addDays(start, i))
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate()
}

export function monthMatrix(anchor: string): (string | null)[][] {
  const d = parseDate(anchor)
  const first = new Date(d.getFullYear(), d.getMonth(), 1)
  const startWeekday = (first.getDay() + 6) % 7 // Monday first
  const total = daysInMonth(d.getFullYear(), d.getMonth())
  const cells: (string | null)[] = Array.from({ length: startWeekday }, () => null)
  for (let i = 0; i < total; i++) {
    cells.push(todayStr(new Date(d.getFullYear(), d.getMonth(), i + 1)))
  }
  while (cells.length % 7 !== 0) cells.push(null)
  const rows: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7))
  return rows
}

export function greetingForNow(d = new Date()): string {
  const h = d.getHours()
  if (h < 5) return '夜里好'
  if (h < 9) return '早上好'
  if (h < 12) return '上午好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  if (h < 23) return '晚上好'
  return '夜里好'
}

export function currentFullDate(d = new Date()): string {
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${weekdayCN(todayStr(d))}`
}

export function timezoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'
  } catch {
    return 'Asia/Shanghai'
  }
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分钟`
}

export function eventTimeLabel(start?: string, end?: string): string {
  if (start && end) return `${start} – ${end}`
  if (start) return start
  return '全天'
}

export function formatTimestamp(ts: number): string {
  const d = new Date(ts)
  const date = todayStr(d)
  const now = new Date()
  const delta = diffDays(date, todayStr(now))
  if (delta === 0) return timeStr(d)
  if (delta === -1) return `昨天 ${timeStr(d)}`
  if (delta === 1) return `明天 ${timeStr(d)}`
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}
