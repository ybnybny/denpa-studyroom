import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AlertCircle, CheckCircle2, Info, Trophy, X, Zap } from 'lucide-react'
import { db, getSettings, updateSettings as persistSettings } from '../lib/db'
import { activePlan } from '../lib/context'
import { adaptPlan, undoAdaptation, type AdaptationUndo } from '../lib/plans'
import { todayStr } from '../lib/dates'
import { on as onBus, type ToastPayload } from '../lib/bus'
import { bootSync, connectSync } from '../lib/sync'
import { CheckinSheet, type CheckinResult } from '../components/CheckinSheet'
import { Brand } from '../components/Mascot'
import { Button, Modal } from '../components/ui'
import type { AppSettings, Plan } from '../lib/types'

interface ToastItem extends ToastPayload {
  id: string
}

interface AdaptationState {
  summary: string
  adjustments: string[]
  undo: AdaptationUndo
  trigger: 'auto' | 'manual'
}

interface AppContextValue {
  settings: AppSettings
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  toggleTheme: () => void
  pushToast: (payload: Omit<ToastPayload, 'onAction'> & { onAction?: () => void }) => void
  openCheckin: (taskId: string) => void
  runAdaptation: (params: { plan: Plan; reason: string; trigger: 'auto' | 'manual' }) => Promise<void>
  adapting: boolean
}

const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

function applyTheme(theme: AppSettings['theme']): 'light' | 'dark' {
  let resolved: 'light' | 'dark'
  if (theme === 'system') {
    resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } else {
    resolved = theme
  }
  document.documentElement.setAttribute('data-theme', resolved)
  document.documentElement.style.colorScheme = resolved
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0d1319' : '#e8edf2')
  return resolved
}

function ToastIcon({ kind }: { kind?: ToastPayload['kind'] }) {
  if (kind === 'success') return <CheckCircle2 size={17} />
  if (kind === 'error' || kind === 'warn') return <AlertCircle size={17} />
  if (kind === 'xp') return <Zap size={17} />
  if (kind === 'achievement') return <Trophy size={17} />
  return <Info size={17} />
}

function ToastHost({ toasts, onDismiss, onAction }: { toasts: ToastItem[]; onDismiss: (id: string) => void; onAction: (toast: ToastItem) => void }) {
  if (toasts.length === 0) return null
  return (
    <div className="toast-host" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind || 'info'}`} role="status">
          <span className="toast-icon"><ToastIcon kind={t.kind} /></span>
          <span className="toast-text">{t.text}</span>
          {t.actionLabel && t.onAction && (
            <button type="button" className="toast-action" onClick={() => onAction(t)}>{t.actionLabel}</button>
          )}
          <button type="button" className="toast-close" aria-label="关闭提示" onClick={() => onDismiss(t.id)}><X size={14} /></button>
        </div>
      ))}
    </div>
  )
}

function AdaptationModal({ state, onClose, onUndo }: { state: AdaptationState | null; onClose: () => void; onUndo: () => void }) {
  return (
    <Modal
      open={!!state}
      onClose={onClose}
      eyebrow={state?.trigger === 'auto' ? '自动调整' : '重新排课'}
      title={state?.trigger === 'auto' ? '已调整后面的安排' : '已重新安排后面的任务'}
      footer={(
        <>
          <Button variant="ghost" onClick={onUndo}>撤销</Button>
          <span className="grow" />
          <Button onClick={onClose}>关闭</Button>
        </>
      )}
    >
      {state && (
        <div className="adapt-body">
          <p className="adapt-summary">{state.summary}</p>
          {state.adjustments.length > 0 && (
            <ul className="adapt-list">
              {state.adjustments.map((a, i) => <li key={i}>{a}</li>)}
            </ul>
          )}
          <p className="muted small">只改了明天及以后的任务；今天和已完成的任务没有动。</p>
        </div>
      )}
    </Modal>
  )
}

function Splash() {
  return (
    <div className="splash">
      <Brand />
      <div className="splash-line">加载中……</div>
    </div>
  )
}

export function AppProvider({ children }: { children: ReactNode }) {
  const liveSettings = useLiveQuery(() => db.settings.get('app'), [])
  const [booted, setBooted] = useState(false)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [checkinTaskId, setCheckinTaskId] = useState<string | null>(null)
  const [adaptation, setAdaptation] = useState<AdaptationState | null>(null)
  const [adapting, setAdapting] = useState(false)
  const adaptingRef = useRef(false)
  const settingsRef = useRef<AppSettings | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      await getSettings()
      const setupKey = window.localStorage.getItem('denpa-setup-key')
      if (setupKey) {
        window.localStorage.removeItem('denpa-setup-key')
        await persistSettings({ apiKey: setupKey })
      }
      const setupSync = window.localStorage.getItem('studyroom-setup-sync')
      if (setupSync) {
        window.localStorage.removeItem('studyroom-setup-sync')
        try { await connectSync(setupSync) } catch { /* 同步配置失败不影响本地使用 */ }
      }
      try { await bootSync() } catch { /* 同步失败不影响本地使用 */ }
      if (!cancelled) setBooted(true)
    })()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    settingsRef.current = liveSettings || null
  }, [liveSettings])

  useEffect(() => {
    if (!liveSettings) return
    applyTheme(liveSettings.theme)
    if (liveSettings.theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme('system')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [liveSettings?.theme])

  const dismissToast = useCallback((id: string) => {
    setToasts((list) => list.filter((t) => t.id !== id))
  }, [])

  const pushToast = useCallback((payload: Omit<ToastPayload, 'onAction'> & { onAction?: () => void }) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    const item: ToastItem = { ...payload, id }
    setToasts((list) => [...list.slice(-2), item])
    const duration = payload.duration ?? (payload.kind === 'error' ? 6000 : payload.kind === 'achievement' ? 4200 : 3000)
    window.setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id))
    }, duration)
  }, [])

  useEffect(() => {
    const offs = [
      onBus('toast', (payload) => pushToast(payload)),
      onBus('xp', (payload) => {
        if (payload.amount > 0) {
          pushToast({ text: `+${payload.amount} 经验${payload.reason ? ` · ${payload.reason}` : ''}`, kind: 'xp', duration: 2200 })
        }
        if (payload.leveledUp && payload.level && payload.title) {
          pushToast({ text: `升到 Lv.${payload.level} · ${payload.title}`, kind: 'achievement', duration: 4200 })
        }
      }),
      onBus('achievement', (payload) => {
        pushToast({ text: `成就：${payload.title}`, kind: 'achievement', duration: 4200 })
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [pushToast])

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    if (patch.theme) {
      window.localStorage.setItem('denpa-theme', patch.theme)
    }
    await persistSettings(patch)
  }, [])

  const toggleTheme = useCallback(() => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
    const next = current === 'dark' ? 'light' : 'dark'
    window.localStorage.setItem('denpa-theme', next)
    applyTheme(next)
    void persistSettings({ theme: next })
  }, [])

  const openCheckin = useCallback((taskId: string) => {
    setCheckinTaskId(taskId)
  }, [])

  const runAdaptation = useCallback(async (params: { plan: Plan; reason: string; trigger: 'auto' | 'manual' }) => {
    if (adaptingRef.current) return
    adaptingRef.current = true
    setAdapting(true)
    try {
      const live = await getSettings()
      const result = await adaptPlan({
        plan: params.plan,
        reason: params.reason,
        trigger: params.trigger,
        settings: live,
      })
      setAdaptation({ summary: result.summary, adjustments: result.adjustments, undo: result.undo, trigger: params.trigger })
    } catch (err) {
      pushToast({
        text: err instanceof Error ? err.message : '调整失败。可以到学习规划页手动调整。',
        kind: 'error',
        duration: 6000,
      })
    } finally {
      adaptingRef.current = false
      setAdapting(false)
    }
  }, [pushToast])

  const handleCheckinSaved = useCallback(async (result: CheckinResult) => {
    const settings = settingsRef.current
    if (!settings?.autoAdapt) return
    const difficult = (result.task.difficulty || result.checkin.difficulty || 0) >= 4
    if (result.status === 'done' && !difficult) return
    const plan = await activePlan()
    if (!plan) return
    if (!plan.daysPlan.some((d) => d.date > todayStr())) return
    const statusLabel = result.status === 'done' ? '完成' : result.status === 'partial' ? '完成一半' : '没做'
    const reason = `用户刚打卡《${result.task.title}》：${statusLabel}${result.task.difficulty || result.checkin.difficulty ? `，难度 ${result.task.difficulty || result.checkin.difficulty}/5` : ''}${result.checkin.note ? `，备注：${result.checkin.note}` : ''}。`
    void runAdaptation({ plan, trigger: 'auto', reason })
  }, [runAdaptation])

  const handleUndoAdaptation = useCallback(async () => {
    if (!adaptation) return
    try {
      await undoAdaptation(adaptation.undo)
      setAdaptation(null)
      pushToast({ text: '已撤销，安排恢复原样。', kind: 'success' })
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '撤销失败。', kind: 'error' })
    }
  }, [adaptation, pushToast])

  const value = useMemo<AppContextValue | null>(() => {
    if (!liveSettings) return null
    return {
      settings: liveSettings,
      updateSettings,
      toggleTheme,
      pushToast,
      openCheckin,
      runAdaptation,
      adapting,
    }
  }, [liveSettings, updateSettings, toggleTheme, pushToast, openCheckin, runAdaptation, adapting])

  if (!booted || !value) return <Splash />

  return (
    <AppContext.Provider value={value}>
      {children}
      <ToastHost toasts={toasts} onDismiss={dismissToast} onAction={(t) => { t.onAction?.(); dismissToast(t.id) }} />
      <CheckinSheet taskId={checkinTaskId} onClose={() => setCheckinTaskId(null)} onSaved={handleCheckinSaved} />
      <AdaptationModal state={adaptation} onClose={() => setAdaptation(null)} onUndo={handleUndoAdaptation} />
      {adapting && (
        <div className="adapting-pill" role="status">
          <span className="signal-bars" aria-hidden="true"><i /><i /><i /></span>
          正在调整后面的计划……
        </div>
      )}
    </AppContext.Provider>
  )
}
