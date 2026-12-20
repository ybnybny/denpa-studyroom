export interface ToastPayload {
  text: string
  kind?: 'info' | 'success' | 'warn' | 'error' | 'xp' | 'achievement'
  actionLabel?: string
  onAction?: () => void
  duration?: number
}

export interface XpPayload {
  amount: number
  reason?: string
  xp: number
  leveledUp?: boolean
  level?: number
  title?: string
}

export interface AchievementPayload {
  id: string
  title: string
}

export type BusPayloads = {
  toast: ToastPayload
  xp: XpPayload
  achievement: AchievementPayload
  'open-checkin': { taskId: string }
  'data-changed': { table: string }
}

export function emit<K extends keyof BusPayloads>(event: K, detail: BusPayloads[K]): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(`denpa:${event}`, { detail }))
}

export function on<K extends keyof BusPayloads>(
  event: K,
  handler: (detail: BusPayloads[K]) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined
  const listener = (e: Event) => handler((e as CustomEvent<BusPayloads[K]>).detail)
  window.addEventListener(`denpa:${event}`, listener)
  return () => window.removeEventListener(`denpa:${event}`, listener)
}

export function toast(text: string, kind: ToastPayload['kind'] = 'info', extra?: Partial<ToastPayload>): void {
  emit('toast', { text, kind, ...extra })
}
