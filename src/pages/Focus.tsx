import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowLeft,
  Check,
  Coffee,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import { todayStr } from '../lib/dates'
import { recordFocusSession } from '../lib/progression'
import { playChime } from '../lib/media'
import { STATES } from '../data/content'
import { Button, ConfirmDialog, IconButton } from '../components/ui'
import type { StudyTask } from '../lib/types'

type Phase = 'setup' | 'running' | 'paused' | 'wandering' | 'break' | 'done' | 'breakDone'

const DURATIONS = [
  { min: 25, label: '25 分钟' },
  { min: 50, label: '50 分钟' },
  { min: 90, label: '90 分钟' },
]

function fmt(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

interface AudioRefs {
  ctx: AudioContext
  source: AudioBufferSourceNode
  gain: GainNode
}

export function Focus() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { openCheckin } = useApp()
  const today = todayStr()
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) || []
  const focusable = useMemo(() => {
    const order: Record<string, number> = { todo: 0, partial: 1, done: 2, skipped: 3 }
    return tasks
      .filter((t) => t.date === today || (t.date < today && t.status === 'todo'))
      .sort((a, b) => order[a.status] - order[b.status] || a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  }, [tasks, today])

  const [phase, setPhase] = useState<Phase>('setup')
  const [durationSec, setDurationSec] = useState(25 * 60)
  const [remainingSec, setRemainingSec] = useState(25 * 60)
  const [endAt, setEndAt] = useState<number | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState('')
  const [ambient, setAmbient] = useState(false)
  const [resetCount, setResetCount] = useState(0)
  const [completedEarly, setCompletedEarly] = useState(false)
  const [sessionMinutes, setSessionMinutes] = useState(0)
  const [sessionXp, setSessionXp] = useState(0)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [earlyOpen, setEarlyOpen] = useState(false)
  const audioRef = useRef<AudioRefs | null>(null)
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null)
  const finishingRef = useRef(false)
  const endRef = useRef<Phase>('setup')
  const taskRef = useRef('')
  const durationRef = useRef(durationSec)
  const startedRef = useRef<number | null>(null)
  const resetCountRef = useRef(resetCount)

  useEffect(() => { endRef.current = phase }, [phase])
  useEffect(() => { taskRef.current = selectedTaskId }, [selectedTaskId])
  useEffect(() => { durationRef.current = durationSec }, [durationSec])
  useEffect(() => { startedRef.current = startedAt }, [startedAt])
  useEffect(() => { resetCountRef.current = resetCount }, [resetCount])

  useEffect(() => {
    const wanted = searchParams.get('task')
    if (wanted) setSelectedTaskId(wanted)
  }, [searchParams])

  const selectedTask: StudyTask | undefined = focusable.find((t) => t.id === selectedTaskId) || tasks.find((t) => t.id === selectedTaskId)

  const stopNoise = useCallback(() => {
    const refs = audioRef.current
    audioRef.current = null
    if (!refs) return
    try { refs.source.stop() } catch { /* already stopped */ }
    try { refs.gain.disconnect() } catch { /* noop */ }
    try { void refs.ctx.close() } catch { /* noop */ }
  }, [])

  const startNoise = useCallback(() => {
    if (audioRef.current) return
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return
      const ctx = new AudioCtx()
      const length = ctx.sampleRate * 2
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      let last = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        last = (last + 0.02 * white) / 1.02
        data[i] = last * 3.2
      }
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 1200
      const gain = ctx.createGain()
      gain.gain.value = 0.055
      source.connect(filter)
      filter.connect(gain)
      gain.connect(ctx.destination)
      source.start()
      audioRef.current = { ctx, source, gain }
    } catch {
      audioRef.current = null
    }
  }, [])

  const requestWake = useCallback(async () => {
    try {
      const wl = (navigator as unknown as { wakeLock?: { request: (type: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock
      if (wl) wakeRef.current = await wl.request('screen')
    } catch {
      wakeRef.current = null
    }
  }, [])

  const releaseWake = useCallback(async () => {
    try { await wakeRef.current?.release() } catch { /* noop */ }
    wakeRef.current = null
  }, [])

  useEffect(() => {
    return () => {
      stopNoise()
      void releaseWake()
    }
  }, [stopNoise, releaseWake])

  useEffect(() => {
    if (phase === 'running' || phase === 'break') {
      if (ambient) startNoise()
      else stopNoise()
    } else {
      stopNoise()
    }
  }, [phase, ambient, startNoise, stopNoise])

  const finishFocus = useCallback(async (early: boolean, elapsedSec: number, durationForSession: number) => {
    if (finishingRef.current) return
    finishingRef.current = true
    const taskId = taskRef.current || undefined
    const started = startedRef.current || (Date.now() - elapsedSec * 1000)
    const ended = Date.now()
    const rawMinutes = early ? Math.floor(elapsedSec / 60) : Math.round(durationForSession / 60)
    const minutes = Math.max(early ? 0 : 1, rawMinutes)
    setPhase('done')
    setEndAt(null)
    setCompletedEarly(early)
    setSessionMinutes(minutes)
    setSessionXp(minutes)
    await stopNoise()
    await releaseWake()
    playChime(early ? 'soft' : 'done')
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try { navigator.vibrate(early ? 60 : [80, 60, 160]) } catch { /* noop */ }
    }
    if (minutes >= 1 && (!early || elapsedSec >= 60)) {
      try {
        const result = await recordFocusSession({
          taskId,
          minutes,
          startedAt: started,
          endedAt: ended,
          resetCount: resetCountRef.current,
        })
        setSessionXp(result.session.xp)
      } catch {
        // XP persistence failure should not block the completion screen.
      }
    } else {
      setSessionXp(0)
    }
    finishingRef.current = false
  }, [releaseWake, stopNoise])

  const finishRef = useRef(finishFocus)
  useEffect(() => { finishRef.current = finishFocus }, [finishFocus])

  useEffect(() => {
    if (phase !== 'running' && phase !== 'break') return
    if (!endAt) return
    const tick = () => {
      const rem = Math.max(0, Math.ceil((endAt - Date.now()) / 1000))
      setRemainingSec(rem)
      if (rem <= 0 && !finishingRef.current) {
        if (endRef.current === 'break') {
          setPhase('breakDone')
          setEndAt(null)
          void stopNoise()
          void releaseWake()
          playChime('soft')
        } else {
          void finishRef.current(false, durationRef.current, durationRef.current)
        }
      }
    }
    tick()
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [phase, endAt, stopNoise, releaseWake])

  const start = (seconds = durationSec) => {
    const now = Date.now()
    finishingRef.current = false
    setDurationSec(seconds)
    setRemainingSec(seconds)
    setStartedAt(now)
    setEndAt(now + seconds * 1000)
    setResetCount(0)
    setCompletedEarly(false)
    setPhase('running')
    void requestWake()
    if (ambient) startNoise()
  }

  const pause = () => {
    if (phase !== 'running') return
    const rem = endAt ? Math.max(0, Math.ceil((endAt - Date.now()) / 1000)) : remainingSec
    setRemainingSec(rem)
    setEndAt(null)
    setPhase('paused')
    void releaseWake()
    stopNoise()
  }

  const resume = () => {
    if (phase !== 'paused' && phase !== 'wandering') return
    const now = Date.now()
    setEndAt(now + remainingSec * 1000)
    setPhase('running')
    void requestWake()
    if (ambient) startNoise()
  }

  const wander = () => {
    if (phase !== 'running') return
    const rem = endAt ? Math.max(0, Math.ceil((endAt - Date.now()) / 1000)) : remainingSec
    setRemainingSec(rem)
    setEndAt(null)
    setPhase('wandering')
    void releaseWake()
    stopNoise()
  }

  const restartFromWander = (seconds: number) => {
    const now = Date.now()
    setResetCount((n) => n + 1)
    setDurationSec(seconds)
    setRemainingSec(seconds)
    setStartedAt(now)
    setEndAt(now + seconds * 1000)
    setPhase('running')
    void requestWake()
    if (ambient) startNoise()
  }

  const startBreak = () => {
    const now = Date.now()
    setDurationSec(5 * 60)
    setRemainingSec(5 * 60)
    setEndAt(now + 5 * 60 * 1000)
    setPhase('break')
    void requestWake()
    if (ambient) startNoise()
  }

  const endEarly = () => {
    const rem = endAt ? Math.max(0, Math.ceil((endAt - Date.now()) / 1000)) : remainingSec
    const elapsed = Math.max(0, durationSec - rem)
    setEarlyOpen(false)
    void finishRef.current(true, elapsed, durationSec)
  }

  const tryLeave = () => {
    if (phase === 'running' || phase === 'paused' || phase === 'wandering') {
      setLeaveOpen(true)
    } else {
      navigate('/')
    }
  }

  const confirmLeave = () => {
    setLeaveOpen(false)
    const rem = endAt ? Math.max(0, Math.ceil((endAt - Date.now()) / 1000)) : remainingSec
    const elapsed = Math.max(0, durationSec - rem)
    if (elapsed >= 60) {
      void finishRef.current(true, elapsed, durationSec)
    } else {
      navigate('/')
    }
  }

  const progress = durationSec > 0 ? Math.max(0, Math.min(1, 1 - remainingSec / durationSec)) : 0
  const showSetup = phase === 'setup'

  return (
    <div className={clsx('focus-screen', (phase === 'running' || phase === 'break') && 'is-running')}>
      <header className="focus-top">
        <div className="focus-top-left">
          <IconButton label="离开专注" onClick={tryLeave}><ArrowLeft size={19} /></IconButton>
          <span className="focus-brand">专注</span>
        </div>
        <div className="focus-top-actions">
          <button type="button" className={clsx('ambient-toggle', ambient && 'is-on')} onClick={() => setAmbient((v) => !v)} aria-pressed={ambient}>
            {ambient ? <Volume2 size={16} /> : <VolumeX size={16} />}
            <span>白噪音</span>
          </button>
        </div>
      </header>

      {showSetup && (
        <div className="focus-body focus-setup">
          <div className="focus-setup-card">
            <label className="field">
              <span className="field-label">绑定任务（可选）</span>
              <select className="select" value={selectedTaskId} onChange={(e) => setSelectedTaskId(e.target.value)}>
                <option value="">不绑定任务</option>
                {focusable.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.status === 'done' ? '✓ ' : t.status === 'partial' ? '◐ ' : ''}{t.title}（{t.minutes} 分钟）
                  </option>
                ))}
              </select>
              {selectedTask && <span className="field-hint">验收：{selectedTask.acceptance}</span>}
            </label>
            <div className="field">
              <span className="field-label">时长</span>
              <div className="focus-duration-row">
                {DURATIONS.map((d) => (
                  <button
                    key={d.min}
                    type="button"
                    className={clsx('focus-duration', durationSec === d.min * 60 && 'is-active')}
                    onClick={() => setDurationSec(d.min * 60)}
                  >
                    <strong>{d.label}</strong>
                  </button>
                ))}
                <button
                  type="button"
                  className={clsx('focus-duration is-short', durationSec === 120 && 'is-active')}
                  onClick={() => { setDurationSec(120); start(120) }}
                >
                  <strong>只做 2 分钟</strong>
                </button>
              </div>
            </div>
          </div>
          <Button size="lg" icon={<Play size={17} />} onClick={() => start(durationSec)}>开始</Button>
        </div>
      )}

      {(phase === 'running' || phase === 'paused' || phase === 'wandering' || phase === 'break') && (
        <div className="focus-body focus-timer-body">
          <div className="focus-task-chip">
            {phase === 'break' ? (
              <span><Coffee size={15} /> 休息 5 分钟</span>
            ) : selectedTask ? (
              <span><Wind size={15} /> {selectedTask.title}</span>
            ) : (
              <span><Wind size={15} /> 未绑定任务</span>
            )}
          </div>
          <div className="focus-time">
            <span className="focus-time-num mono">{fmt(remainingSec)}</span>
            <span className="focus-time-sub mono">{phase === 'break' ? '休息中' : phase === 'paused' ? '已暂停' : phase === 'wandering' ? '走神了' : resetCount > 0 ? `已重新计时 ${resetCount} 次` : '专注中'}</span>
          </div>
          <div className="focus-progress"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>

          {phase === 'wandering' ? (
            <div className="focus-reset-card">
              <h2>走神了</h2>
              <p>可以继续刚才的计时，也可以重新计时。重新计时不会抹掉已经坐过的时间。</p>
              <div className="focus-reset-actions">
                <Button icon={<Play size={15} />} onClick={resume}>继续刚才的</Button>
                <Button variant="outline" icon={<RotateCcw size={15} />} onClick={() => restartFromWander(durationSec)}>重新计时</Button>
                <Button variant="ghost" onClick={() => restartFromWander(120)}>只做 2 分钟</Button>
              </div>
            </div>
          ) : phase === 'paused' ? (
            <div className="focus-paused-card">
              <div className="focus-controls">
                <Button icon={<Play size={16} />} onClick={resume}>继续</Button>
                <Button variant="outline" onClick={() => setEarlyOpen(true)}>提前结束</Button>
              </div>
            </div>
          ) : phase === 'break' ? (
            <div className="focus-controls">
              <Button variant="outline" icon={<Square size={14} />} onClick={() => setEarlyOpen(true)}>结束休息</Button>
            </div>
          ) : (
            <div className="focus-controls">
              <Button icon={<Pause size={16} />} onClick={pause}>暂停</Button>
              <Button variant="outline" icon={<Wind size={16} />} onClick={wander}>走神了</Button>
              <Button variant="ghost" onClick={() => setEarlyOpen(true)}>提前结束</Button>
            </div>
          )}
          {phase !== 'wandering' && phase !== 'paused' && (
            <div className="focus-keys mono">
              {resetCount > 0 ? `已重新计时 ${resetCount} 次 · ` : ''}白噪音{ambient ? '开' : '关'}
            </div>
          )}
        </div>
      )}

      {phase === 'done' && (
        <div className="focus-body focus-done">
          <h1>{completedEarly ? '已结束' : '专注完成'}</h1>
          <div className="focus-done-stats">
            <div><strong className="mono">{sessionMinutes}</strong><span>分钟</span></div>
            <div><strong className="mono">+{sessionXp}</strong><span>经验</span></div>
            {selectedTask && <div><strong><Check size={18} /></strong><span>{selectedTask.title}</span></div>}
          </div>
          {selectedTask && (
            <Button size="lg" icon={<Check size={17} />} onClick={() => openCheckin(selectedTask.id)}>给这项任务打卡</Button>
          )}
          <div className="focus-done-actions">
            <Button variant="outline" icon={<Coffee size={15} />} onClick={startBreak}>休息 5 分钟</Button>
            <Button variant="outline" icon={<Play size={15} />} onClick={() => start(25 * 60)}>再坐 25 分钟</Button>
            <Button variant="ghost" onClick={() => navigate('/')}>回到今日</Button>
          </div>
        </div>
      )}

      {phase === 'breakDone' && (
        <div className="focus-body focus-done">
          <h1>休息结束</h1>
          <div className="focus-done-actions">
            <Button size="lg" icon={<Play size={16} />} onClick={() => { setDurationSec(25 * 60); setRemainingSec(25 * 60); setPhase('setup') }}>继续专注</Button>
            <Button variant="ghost" onClick={() => navigate('/')}>回到今日</Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={leaveOpen}
        title="提前结束？"
        text="已专注的时间会保留。"
        confirmLabel="结束"
        cancelLabel="继续"
        onConfirm={confirmLeave}
        onCancel={() => setLeaveOpen(false)}
      />
      <ConfirmDialog
        open={earlyOpen}
        title={phase === 'break' ? '结束休息？' : STATES.focus.endEarlyConfirm.title}
        text={phase === 'break' ? '可以回去继续任务。' : STATES.focus.endEarlyConfirm.text}
        confirmLabel={phase === 'break' ? '结束休息' : STATES.focus.endEarlyConfirm.confirm}
        cancelLabel={phase === 'break' ? '继续休息' : STATES.focus.endEarlyConfirm.cancel}
        onConfirm={() => {
          if (phase === 'break') {
            setEarlyOpen(false)
            setPhase('breakDone')
            setEndAt(null)
            void stopNoise()
            void releaseWake()
          } else {
            endEarly()
          }
        }}
        onCancel={() => setEarlyOpen(false)}
      />
    </div>
  )
}
