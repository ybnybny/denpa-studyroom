import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, PlugZap, Sparkles } from 'lucide-react'
import { useApp } from '../app/AppContext'
import { ensureSeedDirections } from '../lib/db'
import { testConnection } from '../lib/ai'
import { toast } from '../lib/bus'
import { Brand, RadioMascot } from '../components/Mascot'
import { Button } from '../components/ui'
import {
  DAILY_MINUTES_OPTIONS,
  DEFAULT_INTEREST_OPTIONS,
  ONBOARDING,
} from '../data/content'

type Step = 'welcome' | 'key' | 'interests' | 'minutes' | 'ready'

export function Onboarding() {
  const { settings, updateSettings } = useApp()
  const navigate = useNavigate()
  const hasKey = settings.apiKey.trim().length > 0
  const [step, setStep] = useState<Step>(settings.onboarded ? 'key' : 'welcome')
  const [key, setKey] = useState(settings.apiKey)
  const [showKey, setShowKey] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [keyError, setKeyError] = useState('')
  const [interests, setInterests] = useState<string[]>(settings.interests || [])
  const [customInterest, setCustomInterest] = useState('')
  const [minutes, setMinutes] = useState(settings.dailyMinutes || 240)

  const steps: Step[] = hasKey && !settings.onboarded ? ['welcome', 'interests', 'minutes', 'ready'] : ['welcome', 'key', 'interests', 'minutes', 'ready']
  const visibleSteps = settings.onboarded ? ['key'] : steps
  const stepIndex = Math.max(0, visibleSteps.indexOf(step))

  const go = (next: Step) => { setKeyError(''); setStep(next) }

  const connect = async () => {
    const trimmed = key.trim()
    if (!trimmed) {
      setKeyError('先把密钥粘贴进来。')
      return
    }
    setConnecting(true)
    setKeyError('')
    try {
      const result = await testConnection({ apiKey: trimmed, baseUrl: settings.baseUrl, model: settings.model })
      if (!result.ok) {
        setKeyError(result.message)
        return
      }
      await updateSettings({ apiKey: trimmed })
      toast('接通了。电台有信号。', 'success')
      if (settings.onboarded) {
        navigate('/', { replace: true })
      } else {
        go('interests')
      }
    } finally {
      setConnecting(false)
    }
  }

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (text.trim()) setKey(text.trim())
      else setKeyError('剪贴板里没有文字。')
    } catch {
      setKeyError('浏览器不让读剪贴板。长按输入框粘贴吧。')
    }
  }

  const toggleInterest = (value: string) => {
    setInterests((list) => list.includes(value) ? list.filter((x) => x !== value) : [...list, value])
  }

  const addCustomInterest = () => {
    const value = customInterest.trim()
    if (!value) return
    if (!interests.includes(value)) setInterests((list) => [...list, value])
    setCustomInterest('')
  }

  const nextFromInterests = () => {
    const merged = [...new Set([...interests, customInterest].map((s) => s.trim()).filter(Boolean))]
    setCustomInterest('')
    setInterests(merged)
    go('minutes')
  }

  const finish = async () => {
    const merged = [...new Set([...interests, customInterest].map((s) => s.trim()).filter(Boolean))]
    setCustomInterest('')
    await updateSettings({ onboarded: true, interests: merged, dailyMinutes: minutes })
    await ensureSeedDirections(merged)
    navigate('/', { replace: true })
  }

  const back = () => {
    if (settings.onboarded) return
    if (step === 'key') go('welcome')
    else if (step === 'interests') go(hasKey ? 'welcome' : 'key')
    else if (step === 'minutes') go('interests')
    else if (step === 'ready') go('minutes')
  }

  return (
    <div className="onboarding">
      <div className="onboarding-top">
        <Brand compact />
        {!settings.onboarded && step !== 'welcome' && (
          <button type="button" className="onboarding-back" onClick={back}>
            <ArrowLeft size={15} /> {ONBOARDING.back}
          </button>
        )}
      </div>
      <div className="onboarding-progress" aria-hidden="true">
        {visibleSteps.map((s, i) => <span key={s} className={i <= stepIndex ? 'is-on' : ''} />)}
      </div>

      <div className="onboarding-body">
        {step === 'welcome' && (
          <section className="onboarding-step onboarding-welcome">
            <div className="onboarding-kicker mono">{ONBOARDING.welcome.kicker}</div>
            <RadioMascot size={210} className="onboarding-art" />
            <h1>{ONBOARDING.welcome.title}</h1>
            <p className="onboarding-tagline">{ONBOARDING.welcome.tagline}</p>
            <div className="onboarding-lines">
              {ONBOARDING.welcome.lines.map((line) => <p key={line}>{line}</p>)}
            </div>
            <div className="onboarding-actions">
              <Button size="lg" onClick={() => go(hasKey ? 'interests' : 'key')} icon={<ArrowRight size={17} />}>
                {ONBOARDING.welcome.start}
              </Button>
              <p className="onboarding-hint">{hasKey ? ONBOARDING.welcome.startHintWithKey : ONBOARDING.welcome.startHintNoKey}</p>
            </div>
            <p className="onboarding-note">{ONBOARDING.welcome.note}</p>
          </section>
        )}

        {step === 'key' && (
          <section className="onboarding-step onboarding-key">
            <div className="onboarding-icon"><PlugZap size={28} /></div>
            <h1>{ONBOARDING.apiKey.title}</h1>
            <p className="onboarding-sub">{ONBOARDING.apiKey.subtitle}</p>
            <ol className="key-steps">
              {ONBOARDING.apiKey.steps.map((s, i) => (
                <li key={s}><span className="mono">{String(i + 1).padStart(2, '0')}</span><p>{s}</p></li>
              ))}
            </ol>
            <div className="key-field">
              <div className="key-input-wrap">
                <input
                  className="input mono"
                  type={showKey ? 'text' : 'password'}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={ONBOARDING.apiKey.placeholder}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-label="API 密钥"
                />
                <button type="button" className="key-eye" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? '隐藏密钥' : '显示密钥'}>
                  {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              <button type="button" className="text-link" onClick={pasteFromClipboard}>从剪贴板粘贴</button>
            </div>
            {keyError && <p className="form-error">{keyError}</p>}
            <Button size="lg" onClick={connect} loading={connecting} icon={<PlugZap size={17} />}>
              {connecting ? ONBOARDING.apiKey.connecting : ONBOARDING.apiKey.connect}
            </Button>
            <div className="key-privacy">
              <p>{ONBOARDING.apiKey.privacy}</p>
              <p>{ONBOARDING.apiKey.dataNote}</p>
              <p className="muted">{ONBOARDING.apiKey.security}</p>
              <p className="muted">{ONBOARDING.apiKey.help}</p>
            </div>
          </section>
        )}

        {step === 'interests' && (
          <section className="onboarding-step">
            <div className="onboarding-icon"><Sparkles size={28} /></div>
            <h1>{ONBOARDING.interests.title}</h1>
            <p className="onboarding-sub">{ONBOARDING.interests.subtitle}</p>
            <div className="chip-row interest-chips">
              {[...new Set([...DEFAULT_INTEREST_OPTIONS, ...interests])].map((item) => (
                <button
                  key={item}
                  type="button"
                  className={`chip chip-lg ${interests.includes(item) ? 'is-active' : ''}`}
                  onClick={() => toggleInterest(item)}
                >
                  {interests.includes(item) && <Check size={14} />}
                  {item}
                </button>
              ))}
            </div>
            <div className="custom-interest">
              <input
                className="input"
                value={customInterest}
                onChange={(e) => setCustomInterest(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomInterest() } }}
                placeholder={ONBOARDING.interests.customPlaceholder}
                maxLength={30}
              />
              <Button variant="outline" onClick={addCustomInterest} disabled={!customInterest.trim()}>加上</Button>
            </div>
            <p className="onboarding-note">{ONBOARDING.interests.hint}</p>
            <div className="onboarding-actions">
              <Button size="lg" onClick={nextFromInterests} icon={<ArrowRight size={17} />}>{ONBOARDING.interests.next}</Button>
            </div>
          </section>
        )}

        {step === 'minutes' && (
          <section className="onboarding-step">
            <h1>{ONBOARDING.minutes.title}</h1>
            <p className="onboarding-sub">{ONBOARDING.minutes.subtitle}</p>
            <div className="minutes-options">
              {DAILY_MINUTES_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`minute-option ${minutes === opt.value ? 'is-active' : ''}`}
                  onClick={() => setMinutes(opt.value)}
                >
                  <span className="minute-value">{opt.label}</span>
                  <span className="minute-detail">{opt.detail}</span>
                  {minutes === opt.value && <Check size={16} />}
                </button>
              ))}
            </div>
            <p className="onboarding-note">{ONBOARDING.minutes.hint}</p>
            <div className="onboarding-actions">
              <Button size="lg" onClick={() => go('ready')} icon={<ArrowRight size={17} />}>{ONBOARDING.minutes.next}</Button>
            </div>
          </section>
        )}

        {step === 'ready' && (
          <section className="onboarding-step onboarding-ready">
            <RadioMascot size={190} className="onboarding-art" />
            <h1>{ONBOARDING.ready.title}</h1>
            <p className="onboarding-sub">{ONBOARDING.ready.text}</p>
            <div className="ready-chips">
              {interests.slice(0, 5).map((i) => <span key={i} className="tag">{i}</span>)}
              <span className="tag">{minutes >= 240 ? '高强度' : `${Math.round(minutes / 60)} 小时 / 天`}</span>
            </div>
            <div className="onboarding-actions">
              <Button size="lg" onClick={finish} icon={<ArrowRight size={17} />}>{ONBOARDING.ready.button}</Button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
