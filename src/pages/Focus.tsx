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
import { pickByKey } from '../lib/pick'
import { toast } from '../lib/bus'
import { STATES, VOICE } from '../data/content'
import { RadioMascot } from '../components/Mascot'
import { Button, ConfirmDialog, IconButton } from '../components/ui'
import type { StudyTask } from '../lib/types'

type Phase = 'setup' | 'running' | 'paused' | 'wandering' | 'break' | 'done' | 'breakDone'

const DURATIONS = [
  { min: 25, label: '25 分钟', note: '一小节' },
  { min: 50, label: '50 分钟', note: '一整段' },
  { min: 90, label: '90 分钟', note: '高强度' },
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
  const { settings, openCheckin, pushToast } = useApp()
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
    if (phase === 'wandering') setPhase('running')
    else setPhase('running')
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

  const toggleAmbient = () => {
    setAmbient((v) => !v)
  }

  const progress = durationSec > 0 ? Math.max(0, Math.min(1, 1 - remainingSec / durationSec)) : 0
  const ringRadius = 108
  const circumference = 2 * Math.PI * ringRadius
  const dashOffset = circumference * (1 - progress)
  const voiceKey = phase === 'paused' || phase === 'wandering' ? 'return' : phase === 'break' || phase === 'breakDone' ? 'break' : phase === 'done' ? 'focus' : 'focus'
  const voice = pickByKey(VOICE[voiceKey], `${voiceKey}-${Math.floor(remainingSec / 60)}`)
  const showSetup = phase === 'setup'
  const finishVoice = completedEarly ? '这一小段，先到这儿。' : sessionMinutes <= 2 ? STATES.focus.twoMinutesLine : STATES.focus.completeLine

  return (
    <div className={clsx('focus-screen', (phase === 'running' || phase === 'break') && 'is-running')}>
      <header className="focus-top">
        <div className="focus-top-left">
          <IconButton label="离开专注" onClick={tryLeave}><ArrowLeft size={19} /></IconButton>
          <span className="focus-brand mono">专注电台 · FM 87.6</span>
        </div>
        <div className="focus-top-actions">
          <button type="button" className={clsx('ambient-toggle', ambient && 'is-on')} onClick={toggleAmbient} aria-pressed={ambient}>
            {ambient ? <Volume2 size={16} /> : <VolumeX size={16} />}
            <span>沙沙声</span>
          </button>
        </div>
      </header>

      {showSetup && (
        <div className="focus-body focus-setup">
          <div className="focus-setup-art"><RadioMascot size={180} /></div>
          <div className="eyebrow mono">FOCUS RADIO</div>
          <h1>把手机扣过去，坐一会儿。</h1>
          <p className="focus-setup-line">{voice.text}</p>
          <div className="focus-setup-card">
            <label className="field">
              <span className="field-label">绑定一项任务（可不选）</span>
              <select className="select" value={selectedTaskId} onChange={(e) => setSelectedTaskId(e.target.value)}>
                <option value="">不绑定任务，纯坐一会儿</option>
                {focusable.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.status === 'done' ? '✓ ' : t.status === 'partial' ? '◐ ' : ''}{t.title}（{t.minutes} 分钟）
                  </option>
                ))}
              </select>
              {selectedTask && <span className="field-hint">验收：{selectedTask.acceptance}</span>}
            </label>
            <div className="field">
              <span className="field-label">坐多久</span>
              <div className="focus-duration-row">
                {DURATIONS.map((d) => (
                  <button
                    key={d.min}
                    type="button"
                    className={clsx('focus-duration', durationSec === d.min * 60 && 'is-active')}
                    onClick={() => setDurationSec(d.min * 60)}
                  >
                    <strong>{d.label}</strong>
                    <span>{d.note}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className={clsx('focus-duration is-short', durationSec === 120 && 'is-active')}
                  onClick={() => { setDurationSec(120); start(120) }}
                >
                  <strong>{STATES.focus.twoMinutes}</strong>
                  <span>先启动再说</span>
                </button>
              </div>
            </div>
          </div>
          <Button size="lg" icon={<Play size={17} />} onClick={() => start(durationSec)}>开始专注</Button>
          <p className="focus-hint">{STATES.focus.startHint} 走神了可以按“走神了”，不用从头再来。</p>
        </div>
      )}

      {(phase === 'running' || phase === 'paused' || phase === 'wandering' || phase === 'break') && (
        <div className="focus-body focus-timer-body">
          <div className="focus-task-chip">
            {phase === 'break' ? (
              <span><Coffee size={15} /> {STATES.focus.breakTitle}</span>
            ) : selectedTask ? (
              <span><Wind size={15} /> {selectedTask.title}</span>
            ) : (
              <span><Wind size={15} /> 没有绑定任务。坐满这一段也算。</span>
            )}
          </div>
          <div className="focus-ring-wrap">
            <svg className="focus-ring" viewBox="0 0 240 240" aria-hidden="true">
              <circle cx="120" cy="120" r={ringRadius} className="focus-ring-bg" />
              <circle
                cx="120"
                cy="120"
                r={ringRadius}
                className="focus-ring-progress"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
                transform="rotate(-90 120 120)"
              />
            </svg>
            <div className="focus-time">
              <span className="focus-time-num mono">{fmt(remainingSec)}</span>
              <span className="focus-time-sub mono">{phase === 'break' ? '休息中' : phase === 'paused' ? '暂停' : phase === 'wandering' ? '走神了' : resetCount > 0 ? `重新调频 ${resetCount} 次` : '专注中'}</span>
            </div>
          </div>

          {phase === 'wandering' ? (
            <div className="focus-reset-card">
              <div className="eyebrow mono">ATTENTION DRIFTED</div>
              <h2>走神了。正常。</h2>
              <p>{STATES.focus.wanderingLine}</p>
              <div className="focus-reset-actions">
                <Button icon={<Play size={15} />} onClick={resume}>继续刚才的</Button>
                <Button variant="outline" icon={<RotateCcw size={15} />} onClick={() => restartFromWander(durationSec)}>重新计时</Button>
                <Button variant="ghost" onClick={() => restartFromWander(120)}>{STATES.focus.twoMinutes}</Button>
              </div>
              <p className="muted small">重新计时不会抹掉刚才坐过的时间，只是把这一段重新开始。</p>
            </div>
          ) : phase === 'paused' ? (
            <div className="focus-paused-card">
              <p>{STATES.focus.pausedLine}</p>
              <div className="focus-controls">
                <Button icon={<Play size={16} />} onClick={resume}>{STATES.focus.resume}</Button>
                <Button variant="outline" onClick={() => setEarlyOpen(true)}>提前结束</Button>
              </div>
            </div>
          ) : (
            <>
              <p className="focus-voice">“{voice.text}” <em>— {voice.speaker}</em></p>
              {phase === 'break' ? (
                <div className="focus-controls">
                  <Button variant="outline" icon={<Square size={14} />} onClick={() => setEarlyOpen(true)}>提前结束休息</Button>
                </div>
              ) : (
                <div className="focus-controls">
                  <Button icon={<Pause size={16} />} onClick={pause}>{STATES.focus.pause}</Button>
                  <Button variant="outline" icon={<Wind size={16} />} onClick={wander}>{STATES.focus.wandering}</Button>
                  <Button variant="ghost" onClick={() => setEarlyOpen(true)}>提前结束</Button>
                </div>
              )}
            </>
          )}
          {phase !== 'wandering' && phase !== 'paused' && (
            <div className="focus-keys mono">
              {resetCount > 0 ? `这一段已重新调频 ${resetCount} 次 · ` : ''}沙沙声{ambient ? '开着' : '关着'} · 屏幕会尽量保持常亮
            </div>
          )}
        </div>
      )}

      {phase === 'done' && (
        <div className="focus-body focus-done">
          <div className="focus-done-art"><RadioMascot size={180} /></div>
          <div className="eyebrow mono">{completedEarly ? 'STOPPED EARLY' : 'SESSION CLEAR'}</div>
          <h1>{completedEarly ? '先到这儿。' : '坐满了。'}</h1>
          <p className="focus-done-line">{finishVoice}</p>
          <div className="focus-done-stats">
            <div><strong className="mono">{sessionMinutes}</strong><span>分钟</span></div>
            <div><strong className="mono">+{sessionXp}</strong><span>电波值</span></div>
            {selectedTask && <div><strong><Check size={18} /></strong><span>{selectedTask.title}</span></div>}
          </div>
          {selectedTask && (
            <Button size="lg" icon={<Check size={17} />} onClick={() => openCheckin(selectedTask.id)}>给这项任务打卡</Button>
          )}
          <div className="focus-done-actions">
            <Button variant="outline" icon={<Coffee size={15} />} onClick={startBreak}>休息 5 分钟</Button>
            <Button variant="outline" icon={<Play size={15} />} onClick={() => start(25 * 60)}>再坐 25 分钟</Button>
            <Button variant="ghost" onClick={() => navigate('/')}>回今日</Button>
          </div>
          {selectedTask && <p className="focus-hint">打卡时选“做完了 / 只做了一半 / 今天没做”。做不完就老实选，计划会跟着调。</p>}
        </div>
      )}

      {phase === 'breakDone' && (
        <div className="focus-body focus-done">
          <div className="focus-done-art"><RadioMascot size={160} /></div>
          <div className="eyebrow mono">BREAK OVER</div>
          <h1>{STATES.focus.breakEnd}</h1>
          <p className="focus-done-line">{STATES.focus.breakLine}</p>
          <div className="focus-done-actions">
            <Button size="lg" icon={<Play size={16} />} onClick={() => { setDurationSec(25 * 60); setRemainingSec(25 * 60); setPhase('setup') }}>{STATES.focus.backToFocus}</Button>
            <Button variant="ghost" onClick={() => navigate('/')}>回今日</Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={leaveOpen}
        title="要提前结束？"
        text="已经坐过的时间会留下，没坐完的就不要了。"
        confirmLabel="结束"
        cancelLabel="再坐会儿"
        onConfirm={confirmLeave}
        onCancel={() => setLeaveOpen(false)}
      />
      <ConfirmDialog
        open={earlyOpen}
        title={phase === 'break' ? '提前结束休息？' : STATES.focus.endEarlyConfirm.title}
        text={phase === 'break' ? '回去接着做也行。' : STATES.focus.endEarlyConfirm.text}
        confirmLabel={phase === 'break' ? '结束休息' : STATES.focus.endEarlyConfirm.confirm}
        cancelLabel={STATES.focus.endEarlyConfirm.cancel}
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
