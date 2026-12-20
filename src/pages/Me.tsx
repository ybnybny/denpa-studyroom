import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BadgeCheck,
  Check,
  ChevronRight,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload,
  UserRound,
  X,
  Zap,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { db, uid, buildExport, importBackup, clearAllStudyData } from '../lib/db'
import { testConnection } from '../lib/ai'
import { getStats, levelInfo } from '../lib/progression'
import { formatDuration, formatTimestamp, todayStr } from '../lib/dates'
import { toast } from '../lib/bus'
import {
  connectSync,
  createSync,
  disableSync,
  getSyncCode,
  isSyncReady,
  pullForce,
  pushForce,
  syncNow,
} from '../lib/sync'
import { ACHIEVEMENTS, OJ_LIST } from '../data/content'
import { SupplyGlyph } from '../components/Mascot'
import {
  Button,
  Card,
  ConfirmDialog,
  IconButton,
  Modal,
  PageHeader,
  ProgressBar,
  Segmented,
  Toggle,
} from '../components/ui'
import type { AppExport, OjId, ThinkingLevel, ThemeMode } from '../lib/types'

function AchievementIcon({ icon, unlocked }: { icon: string; unlocked: boolean }) {
  return (
    <span className={clsx('achievement-icon', unlocked && 'is-on')}>
      <SupplyGlyph icon={icon} size={20} />
    </span>
  )
}

function syncStatusText(sync: ReturnType<typeof useSyncSettings>): string {
  if (!sync) return ''
  if (sync.conflict) return '两台设备都有新修改，需要选择保留哪一份'
  if (sync.dirty) return '有修改，正在等待上传'
  return '已同步'
}

function useSyncSettings() {
  const { settings } = useApp()
  return settings.sync
}

export function Me() {
  const { settings, updateSettings, pushToast } = useApp()
  const stats = useLiveQuery(() => getStats(), [settings.xp])
  const memories = useLiveQuery(() => db.memories.orderBy('createdAt').reverse().toArray(), [])
  const level = levelInfo(settings.xp)
  const sync = useSyncSettings()

  const [keyDraft, setKeyDraft] = useState(settings.apiKey)
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [newMemory, setNewMemory] = useState('')
  const [importPending, setImportPending] = useState<AppExport | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearBusy, setClearBusy] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null)
  const [standalone, setStandalone] = useState(false)
  const [syncCodeVisible, setSyncCodeVisible] = useState(false)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncMsg, setSyncMsg] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  const [tokenInput, setTokenInput] = useState('')
  const [codeInput, setCodeInput] = useState('')
  const [newCode, setNewCode] = useState('')
  const [syncModalError, setSyncModalError] = useState('')
  const [syncModalBusy, setSyncModalBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setKeyDraft(settings.apiKey)
  }, [settings.apiKey])

  useEffect(() => {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
    setStandalone(isStandalone)
    const handler = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> })
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  const saveKey = async () => {
    const key = keyDraft.trim()
    if (!key) { setKeyMsg({ ok: false, text: '密钥不能为空。' }); return }
    setTesting(true)
    setKeyMsg(null)
    try {
      const result = await testConnection({ apiKey: key, baseUrl: settings.baseUrl, model: settings.model })
      if (result.ok) {
        await updateSettings({ apiKey: key })
        setKeyMsg({ ok: true, text: result.message })
        toast('密钥已保存。', 'success')
      } else {
        setKeyMsg({ ok: false, text: result.message })
      }
    } catch (err) {
      setKeyMsg({ ok: false, text: err instanceof Error ? err.message : '连接失败。' })
    } finally {
      setTesting(false)
    }
  }

  const addMemory = async () => {
    const text = newMemory.trim()
    if (!text) return
    if ((memories || []).some((m) => m.text.toLowerCase() === text.toLowerCase())) {
      pushToast({ text: '这条已经记过了。', kind: 'info' })
      return
    }
    await db.memories.put({ id: uid('mem'), text, kind: 'preference', createdAt: Date.now(), source: 'manual' })
    setNewMemory('')
    toast('已记录。', 'success')
  }

  const removeMemory = async (id: string) => {
    await db.memories.delete(id)
  }

  const toggleOj = async (id: OjId) => {
    const current = settings.preferredOjs || []
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    await updateSettings({ preferredOjs: next })
  }

  const exportData = async () => {
    try {
      const payload = await buildExport()
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `studyroom-backup-${todayStr()}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 2000)
      toast('已导出备份。', 'success')
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '导出失败。', kind: 'error' })
    }
  }

  const pickImport = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as AppExport
      if (parsed.app !== 'denpa-studyroom' || !parsed.tables) throw new Error('这不是这份备份文件。')
      setImportPending(parsed)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '无法读取这个文件。', kind: 'error' })
    }
  }

  const confirmImport = async () => {
    if (!importPending) return
    setImportBusy(true)
    try {
      await importBackup(importPending, true)
      toast('已导入，正在重新加载……', 'success')
      window.setTimeout(() => window.location.reload(), 700)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '导入失败。', kind: 'error' })
      setImportBusy(false)
    }
  }

  const clearAll = async () => {
    setClearBusy(true)
    try {
      await clearAllStudyData(true)
      toast('已清空数据。', 'success')
      window.setTimeout(() => window.location.reload(), 700)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '清空失败。', kind: 'error' })
      setClearBusy(false)
    }
  }

  const install = async () => {
    if (installPrompt) {
      await installPrompt.prompt()
      await installPrompt.userChoice
      setInstallPrompt(null)
    } else {
      pushToast({
        text: '浏览器菜单里找“添加到主屏幕”或“安装应用”。iPhone：分享 → 添加到主屏幕。',
        kind: 'info',
        duration: 6000,
      })
    }
  }

  const copyText = async (text: string, label = '已复制。') => {
    try {
      await navigator.clipboard.writeText(text)
      toast(label, 'success')
    } catch {
      pushToast({ text: '复制失败，请手动选中复制。', kind: 'error' })
    }
  }

  const openCreate = () => {
    setTokenInput('')
    setNewCode('')
    setSyncModalError('')
    setCreateOpen(true)
  }

  const openConnect = () => {
    setCodeInput('')
    setSyncModalError('')
    setConnectOpen(true)
  }

  const doCreate = async () => {
    const value = tokenInput.trim()
    if (!/^github_pat_[A-Za-z0-9_]+$/.test(value)) {
      setSyncModalError('请填写 Fine-grained token（github_pat_ 开头）。')
      return
    }
    setSyncModalBusy(true)
    setSyncModalError('')
    try {
      const { code, result } = await createSync(value)
      setNewCode(code)
      setSyncMsg(result.action === 'pushed' ? '已创建同步，并上传了本机数据。' : result.message)
    } catch (err) {
      setSyncModalError(err instanceof Error ? err.message : '创建同步失败。')
    } finally {
      setSyncModalBusy(false)
    }
  }

  const doConnect = async () => {
    const code = codeInput.trim()
    if (!/^gh1\|[a-f0-9]{20,40}\|[A-Za-z0-9_-]{16,128}\|github_pat_[A-Za-z0-9_]+$/i.test(code)) {
      setSyncModalError('同步码格式不对。需要完整的 gh1|... 同步码。')
      return
    }
    setSyncModalBusy(true)
    setSyncModalError('')
    try {
      const result = await connectSync(code)
      if (result.action === 'conflict') {
        setSyncModalError(result.message)
        return
      }
      setSyncMsg(result.message)
      toast(result.message, 'success')
      if (result.reload) window.setTimeout(() => window.location.reload(), 900)
      else setConnectOpen(false)
    } catch (err) {
      setSyncModalError(err instanceof Error ? err.message : '连接同步失败。')
    } finally {
      setSyncModalBusy(false)
    }
  }

  const runSync = async () => {
    setSyncBusy(true)
    setSyncMsg('')
    try {
      const result = await syncNow()
      setSyncMsg(result.message)
      toast(result.message, result.action === 'conflict' ? 'warn' : 'success')
      if (result.reload) window.setTimeout(() => window.location.reload(), 800)
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : '同步失败。')
    } finally {
      setSyncBusy(false)
    }
  }

  const uploadForce = async () => {
    setSyncBusy(true)
    try {
      const result = await pushForce()
      setSyncMsg(result.message)
      toast(result.message, result.action === 'pushed' ? 'success' : 'error')
    } finally {
      setSyncBusy(false)
    }
  }

  const pullForceNow = async () => {
    setSyncBusy(true)
    try {
      const result = await pullForce()
      setSyncMsg(result.message)
      toast(result.message, result.action === 'pulled' ? 'success' : 'error')
      if (result.action === 'pulled') window.setTimeout(() => window.location.reload(), 900)
    } finally {
      setSyncBusy(false)
    }
  }

  const closeSync = async () => {
    await disableSync()
    setSyncMsg('')
    setNewCode('')
    toast('已关闭同步。本机数据仍在。', 'success')
  }

  const unlocked = new Set(settings.unlockedAchievements || [])
  const unlockedCount = ACHIEVEMENTS.filter((a) => unlocked.has(a.id)).length
  const isIos = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)
  const syncCode = getSyncCode(sync)

  return (
    <div className="me-page page-enter">
      <PageHeader title="我的" />

      <Card className="profile-card">
        <div className="profile-top">
          <div>
            <div className="profile-level-line">
              <span className="mono">Lv.{level.level}</span>
              <strong>{level.title}</strong>
              <span className="mono muted">{settings.xp} 经验</span>
            </div>
            <div className="profile-xp">
              <ProgressBar value={level.progress * 100} />
              <span className="mono">{level.currentXp} / {level.levelSpan} XP</span>
            </div>
          </div>
        </div>
        <div className="profile-stats">
          <div><strong>{stats?.tasksDone ?? 0}</strong><span>完成任务</span></div>
          <div><strong>{formatDuration(stats?.focusMinutes ?? 0).replace(' ', '')}</strong><span>专注时长</span></div>
          <div><strong>{stats?.notes ?? 0}</strong><span>笔记</span></div>
          <div><strong>{stats?.currentStreak ?? 0}</strong><span>连续天数</span></div>
          <div><strong>{stats?.reviewReps ?? 0}</strong><span>次复习</span></div>
          <div><strong>{stats?.gradings ?? 0}</strong><span>份批改</span></div>
        </div>
      </Card>

      {!standalone && (
        <Card className="install-card">
          <div className="install-icon"><Smartphone size={22} /></div>
          <div className="install-main">
            <h3>添加到主屏幕</h3>
            <p>{isIos ? 'iPhone：Safari → 分享 → 添加到主屏幕。' : '浏览器菜单 → 添加到主屏幕 / 安装应用。'}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void install()}>{installPrompt ? '添加' : '方法'}</Button>
        </Card>
      )}

      <section className="me-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">同步</h2>
            <p className="section-sub">手机和电脑可用同一个同步码。数据压缩后用同步码加密，再存进你 GitHub 账号的私有 Gist；GitHub 只能看到密文。</p>
          </div>
        </div>
        <Card className="sync-card">
          {!(sync?.enabled && sync.provider === 'gist') ? (
            <>
              <div className="sync-off">
                <p>开启后，本机改动会自动上传；另一台设备输入同一个同步码即可同步。需要一枚只允许 Gists 读写的 GitHub Fine-grained token。</p>
                <div className="sync-actions">
                  <Button icon={<CloudUpload size={16} />} onClick={openCreate}>开启同步</Button>
                  <Button variant="outline" icon={<CloudDownload size={16} />} onClick={openConnect}>输入同步码</Button>
                </div>
              </div>
              {!isSyncReady() && <p className="form-error">当前页面不是 HTTPS，浏览器不允许加密同步；请使用线上网址或 localhost。</p>}
            </>
          ) : (
            <>
              <div className="sync-status-row">
                <div className="sync-status">
                  <Cloud size={18} />
                  <div>
                    <strong>{syncStatusText(sync)}</strong>
                    <span className="muted small">
                      {sync.lastSyncAt ? `上次同步：${formatTimestamp(sync.lastSyncAt)}` : '还没有完成过同步'}
                      {sync.conflict ? '。两台设备都有新修改，请选择保留哪一份。' : ''}
                    </span>
                  </div>
                </div>
                <Button variant="outline" size="sm" icon={<RefreshCw size={14} />} onClick={() => void runSync()} loading={syncBusy}>立即同步</Button>
              </div>
              {syncMsg && <p className="muted small">{syncMsg}</p>}
              <div className="sync-code-row">
                <span className="sync-code-label">同步码</span>
                <code className="sync-code mono">{syncCodeVisible ? syncCode : 'gh1|••••••••••••••••'}</code>
                <IconButton label={syncCodeVisible ? '隐藏同步码' : '显示同步码'} onClick={() => setSyncCodeVisible((v) => !v)}>
                  {syncCodeVisible ? <EyeOff size={16} /> : <Eye size={16} />}
                </IconButton>
                <Button variant="ghost" size="sm" icon={<Copy size={14} />} onClick={() => void copyText(syncCode, '同步码已复制。')}>复制</Button>
              </div>
              {sync.conflict && (
                <div className="sync-conflict">
                  <Button icon={<CloudUpload size={15} />} onClick={() => void uploadForce()}>上传本机，覆盖云端</Button>
                  <Button variant="outline" icon={<CloudDownload size={15} />} onClick={() => void pullForceNow()}>从云端恢复，覆盖本机</Button>
                </div>
              )}
              <p className="muted small">同步码包含 Gist ID、加密密钥和 GitHub 令牌，等同于密码，不要外传。两台设备同时修改时需要选择保留哪一份；不确定时先导出本机备份。</p>
              <div className="sync-actions">
                <Button variant="ghost" size="sm" icon={<CloudUpload size={14} />} onClick={() => void uploadForce()}>上传本机</Button>
                <Button variant="ghost" size="sm" icon={<CloudDownload size={14} />} onClick={() => void pullForceNow()}>从云端恢复</Button>
                <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => void closeSync()}>关闭同步</Button>
              </div>
            </>
          )}
        </Card>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">成就 <span className="mono section-count">{unlockedCount} / {ACHIEVEMENTS.length}</span></h2>
          </div>
        </div>
        <div className="achievement-grid">
          {ACHIEVEMENTS.map((a) => {
            const has = unlocked.has(a.id)
            return (
              <article key={a.id} className={clsx('achievement-card', has && 'is-unlocked')}>
                <AchievementIcon icon={a.icon} unlocked={has} />
                <div>
                  <h3>{a.title}</h3>
                  <p>{a.description}</p>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">AI 连接</h2>
            <p className="section-sub">密钥只保存在这台设备的浏览器里，用于直接请求 DeepSeek。</p>
          </div>
        </div>
        <Card className="settings-card">
          <div className="settings-row">
            <div className="settings-label"><KeyRound size={17} /><span>DeepSeek API Key</span></div>
            <div className="key-field">
              <div className="key-input-wrap">
                <input
                  className={`input mono ${showKey ? '' : 'key-masked'}`}
                  type="text"
                  value={keyDraft}
                  onChange={(e) => { setKeyDraft(e.target.value); setKeyMsg(null) }}
                  placeholder="sk-..."
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  inputMode="text"
                  spellCheck={false}
                  aria-label="DeepSeek API Key"
                />
                <button type="button" className="key-eye" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? '隐藏密钥' : '显示密钥'}>
                  {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              <div className="settings-actions">
                <Button variant="outline" size="sm" onClick={() => void saveKey()} loading={testing}>保存并测试</Button>
              </div>
              {keyMsg && <p className={keyMsg.ok ? 'form-ok' : 'form-error'}>{keyMsg.ok ? <Check size={13} /> : <X size={13} />} {keyMsg.text}</p>}
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><Zap size={17} /><span>模型</span></div>
            <div className="settings-control">
              <select
                className="select"
                value={settings.model}
                onChange={(e) => void updateSettings({ model: e.target.value as 'deepseek-flash' | 'deepseek-v4-pro' })}
              >
                <option value="deepseek-flash">DeepSeek-V4.1-Flash（支持看图）</option>
                <option value="deepseek-v4-pro">DeepSeek-V4-Pro（纯文本，不支持看图）</option>
              </select>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><RefreshCw size={17} /><span>思考强度</span></div>
            <div className="settings-control">
              <Segmented<ThinkingLevel>
                value={settings.thinking}
                onChange={(value) => void updateSettings({ thinking: value })}
                options={[
                  { value: 'off', label: '快速', title: '不思考，最快' },
                  { value: 'low', label: '标准', title: '默认' },
                  { value: 'high', label: '深入', title: '难题用，慢一点' },
                ]}
                size="sm"
                ariaLabel="思考强度"
              />
            </div>
          </div>
        </Card>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">偏好</h2>
          </div>
        </div>
        <Card className="settings-card">
          <div className="settings-row">
            <div className="settings-label"><UserRound size={17} /><span>默认答疑模式</span></div>
            <div className="settings-control">
              <Segmented<'guide' | 'direct'>
                value={settings.defaultChatMode}
                onChange={(value) => void updateSettings({ defaultChatMode: value })}
                options={[
                  { value: 'guide', label: '引导' },
                  { value: 'direct', label: '直接' },
                ]}
                size="sm"
                ariaLabel="默认答疑模式"
              />
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><Smartphone size={17} /><span>主题</span></div>
            <div className="settings-control">
              <Segmented<ThemeMode>
                value={settings.theme}
                onChange={(value) => void updateSettings({ theme: value })}
                options={[
                  { value: 'system', label: '跟随系统' },
                  { value: 'light', label: '白天' },
                  { value: 'dark', label: '黑夜' },
                ]}
                size="sm"
                ariaLabel="主题"
              />
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><BadgeCheck size={17} /><span>每日目标</span></div>
            <div className="settings-control">
              <Toggle
                checked={settings.gamification}
                onChange={(v) => void updateSettings({ gamification: v })}
                label="显示每日目标和经验"
                hint="关掉后仍会记录经验和任务，只是不显示每日目标卡片。"
              />
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><RefreshCw size={17} /><span>自动调整计划</span></div>
            <div className="settings-control">
              <Toggle
                checked={settings.autoAdapt}
                onChange={(v) => void updateSettings({ autoAdapt: v })}
                label="打卡不理想时，自动调整明天及以后的任务"
                hint="完成一半、没做或难度 ≥ 4 时触发；只改未来，可撤销。"
              />
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><BadgeCheck size={17} /><span>自动笔记</span></div>
            <div className="settings-control">
              <Toggle
                checked={settings.autoNote}
                onChange={(v) => void updateSettings({ autoNote: v })}
                label="聊够三轮，自动整理成笔记"
                hint="也可以随时在聊天右上角手动整理。"
              />
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><Zap size={17} /><span>默认学习强度</span></div>
            <div className="settings-control">
              <div className="settings-inline-fields">
                <label className="field field-inline">
                  <span className="field-label">每天</span>
                  <select className="select" value={settings.dailyMinutes} onChange={(e) => void updateSettings({ dailyMinutes: Number(e.target.value) })}>
                    {[60, 120, 180, 240, 360].map((m) => <option key={m} value={m}>{m / 60} 小时</option>)}
                  </select>
                </label>
                <label className="field field-inline">
                  <span className="field-label">规划默认</span>
                  <select className="select" value={settings.daysPerPlan} onChange={(e) => void updateSettings({ daysPerPlan: Number(e.target.value) })}>
                    {[7, 14].map((d) => <option key={d} value={d}>{d} 天</option>)}
                  </select>
                </label>
              </div>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><ChevronRight size={17} /><span>常用 OJ</span></div>
            <div className="settings-control">
              <div className="chip-row">
                {OJ_LIST.map((oj) => (
                  <button
                    key={oj.id}
                    type="button"
                    className={`chip ${settings.preferredOjs?.includes(oj.id) ? 'is-active' : ''}`}
                    onClick={() => void toggleOj(oj.id)}
                  >
                    {oj.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">记忆 <span className="mono section-count">{memories?.length ?? 0}</span></h2>
            <p className="section-sub">你说“以后……”“记住……”时，会记在这里。可以随时删除。</p>
          </div>
        </div>
        <Card className="memory-card">
          {(memories || []).length === 0 ? (
            <p className="muted">还没有记录。</p>
          ) : (
            <div className="memory-list">
              {(memories || []).map((m) => (
                <div key={m.id} className="memory-row">
                  <span className="memory-kind mono">{m.kind === 'preference' ? '偏好' : m.kind === 'style' ? '说话方式' : m.kind === 'goal' ? '目标' : '事实'}</span>
                  <p>{m.text}</p>
                  <IconButton label="删除这条记忆" onClick={() => void removeMemory(m.id)}><X size={15} /></IconButton>
                </div>
              ))}
            </div>
          )}
          <div className="memory-add">
            <input
              className="input"
              value={newMemory}
              onChange={(e) => setNewMemory(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void addMemory() }}
              placeholder="例：讲概念时先给一个具体例子，再给定义。"
              maxLength={200}
            />
            <Button variant="outline" icon={<Plus size={15} />} onClick={() => void addMemory()} disabled={!newMemory.trim()}>添加</Button>
          </div>
        </Card>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">数据与备份</h2>
            <p className="section-sub">对话、日程、任务、笔记保存在这台设备。换设备前可导出；密钥和同步码不会写进备份。</p>
          </div>
        </div>
        <Card className="data-card">
          <div className="data-actions">
            <Button variant="outline" icon={<Download size={16} />} onClick={() => void exportData()}>导出备份</Button>
            <Button variant="outline" icon={<Upload size={16} />} onClick={() => fileInputRef.current?.click()}>导入备份</Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="visually-hidden"
              onChange={(e) => { void pickImport(e.target.files?.[0]); e.target.value = '' }}
            />
            <span className="grow" />
            <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => setClearOpen(true)}>清空全部数据</Button>
          </div>
          <div className="data-facts">
            <div><strong>{stats?.conversations ?? 0}</strong><span>对话</span></div>
            <div><strong>{stats?.tasksDone ?? 0}</strong><span>完成任务</span></div>
            <div><strong>{stats?.plans ?? 0}</strong><span>规划</span></div>
            <div><strong>{stats?.exercises ?? 0}</strong><span>习题集</span></div>
            <div><strong>{stats?.notes ?? 0}</strong><span>笔记</span></div>
            <div><strong>{stats?.reviewItems ?? 0}</strong><span>复习卡</span></div>
          </div>
          <p className="muted small">导入会覆盖当前设备上的记录，但保留当前密钥和同步设置。导入或清空后会重新载入页面。</p>
        </Card>
      </section>

      <Card className="about-card">
        <div>
          <p>AI 由 DeepSeek 提供。聊天内容会发送给 DeepSeek 生成回答；密钥只保存在本机。数据默认存在本机；开启同步后，会以加密形式存到你 GitHub 账号的私有 Gist。</p>
        </div>
      </Card>

      <Modal
        open={createOpen}
        onClose={() => { if (!syncModalBusy) setCreateOpen(false) }}
        title="开启同步（GitHub Gist）"
        footer={newCode ? (
          <Button onClick={() => setCreateOpen(false)}>完成</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={syncModalBusy}>取消</Button>
            <span className="grow" />
            <Button onClick={() => void doCreate()} loading={syncModalBusy}>创建</Button>
          </>
        )}
      >
        {newCode ? (
          <div className="sync-modal">
            <p>同步已开启。把这串同步码输入另一台设备，或保存好。</p>
            <div className="sync-code-box">
              <code className="mono">{newCode}</code>
              <Button variant="outline" size="sm" icon={<Copy size={14} />} onClick={() => void copyText(newCode, '同步码已复制。')}>复制</Button>
            </div>
            <p className="muted small">同步码里有 GitHub 令牌和加密密钥，等同于密码，不要发给别人。另一台设备：打开同一个网址 →「我的」→「输入同步码」。</p>
            {syncMsg && <p className="muted small">{syncMsg}</p>}
          </div>
        ) : (
          <div className="sync-modal">
            <p>同步需要一个只允许 Gists 读写的 GitHub Fine-grained token。数据会存进你账号里的私有 Gist。</p>
            <ol className="sync-steps">
              <li>打开 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">GitHub Fine-grained token 创建页</a>。</li>
              <li>Token name 随便写（如 <code>studyroom-sync</code>）。Expiration 可选 No expiration。</li>
              <li>Repository access 选 <strong>Public repositories</strong> 即可；Account permissions 里找到 <strong>Gists</strong>，设为 <strong>Read and write</strong>。</li>
              <li>生成后复制 <code>github_pat_</code> 开头的令牌，贴到下面。</li>
            </ol>
            <label className="field">
              <span className="field-label">GitHub 令牌</span>
              <input
                className="input mono"
                type="text"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="github_pat_..."
              />
            </label>
            {syncModalError && <p className="form-error">{syncModalError}</p>}
            <p className="muted small">当前数据会作为第一份上传。令牌和同步码只保存在本机。</p>
          </div>
        )}
      </Modal>

      <Modal
        open={connectOpen}
        onClose={() => { if (!syncModalBusy) setConnectOpen(false) }}
        title="输入同步码"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setConnectOpen(false)} disabled={syncModalBusy}>取消</Button>
            <span className="grow" />
            <Button onClick={() => void doConnect()} loading={syncModalBusy}>连接</Button>
          </>
        )}
      >
        <div className="sync-modal">
          <p>输入另一台设备「我的 → 同步」里的同步码。连接后会用云端数据覆盖本机当前数据。</p>
          <label className="field">
            <span className="field-label">同步码</span>
            <input className="input mono" value={codeInput} onChange={(e) => setCodeInput(e.target.value)} placeholder="gh1|xxxxx|xxxxx|github_pat_..." autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </label>
          {syncModalError && <p className="form-error">{syncModalError}</p>}
          <p className="muted small">如果本机已有重要记录，先取消并导出备份。</p>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!importPending}
        title="导入这份备份？"
        text={importPending ? `备份时间：${formatTimestamp(importPending.exportedAt)}。导入会覆盖当前设备上的记录；当前密钥会保留。` : ''}
        confirmLabel="覆盖并导入"
        danger
        loading={importBusy}
        onConfirm={() => void confirmImport()}
        onCancel={() => setImportPending(null)}
      />

      <ConfirmDialog
        open={clearOpen}
        title="清空全部数据？"
        text="对话、日程、任务、规划、笔记、复习、成就和经验都会清掉，无法恢复。密钥、主题和同步设置会保留。建议先导出备份。"
        confirmLabel="清空"
        danger
        loading={clearBusy}
        onConfirm={() => void clearAll()}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  )
}
