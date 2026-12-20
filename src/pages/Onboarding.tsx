import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { useApp } from '../app/AppContext'
import { testConnection } from '../lib/ai'
import { Brand } from '../components/Mascot'
import { Button, Card } from '../components/ui'

export function Onboarding() {
  const { settings, updateSettings } = useApp()
  const navigate = useNavigate()
  const [draft, setDraft] = useState(settings.apiKey)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState(false)

  const connect = async () => {
    const key = draft.trim()
    if (!key) {
      setError('请填写 API Key。')
      return
    }
    setBusy(true)
    setError('')
    setOk(false)
    try {
      const result = await testConnection({ apiKey: key, baseUrl: settings.baseUrl, model: settings.model })
      if (!result.ok) {
        setError(result.message)
        return
      }
      await updateSettings({ apiKey: key })
      setOk(true)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接失败。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="onboarding">
      <div className="onboarding-panel">
        <Brand />
        <h1>连接 AI</h1>
        <p className="onboarding-sub">填写 DeepSeek API Key。只保存在这台设备上。</p>
        <Card className="onboarding-card">
          <div className="key-input-wrap">
            <input
              className={`input mono ${show ? '' : 'key-masked'}`}
              type="text"
              value={draft}
              onChange={(e) => { setDraft(e.target.value); setError('') }}
              placeholder="sk-..."
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              inputMode="text"
              spellCheck={false}
              autoFocus
              aria-label="API Key"
              onKeyDown={(e) => { if (e.key === 'Enter') void connect() }}
            />
            <button type="button" className="key-eye" onClick={() => setShow((v) => !v)} aria-label={show ? '隐藏' : '显示'}>
              {show ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          {error && <p className="form-error">{error}</p>}
          {ok && <p className="form-ok">连接成功。</p>}
          <Button size="lg" loading={busy} onClick={() => void connect()}>连接</Button>
        </Card>
        <p className="onboarding-note">密钥只用于直接请求 DeepSeek，聊天内容会发送给 DeepSeek 生成回答。没有密钥可在 platform.deepseek.com 创建。</p>
      </div>
    </div>
  )
}
