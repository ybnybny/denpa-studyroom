import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BadgeCheck,
  Check,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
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
import { formatCN, formatDuration, formatTimestamp, todayStr } from '../lib/dates'
import { toast } from '../lib/bus'
import {
  ACHIEVEMENTS,
  CANONICAL_RESOURCES,
  OJ_LIST,
  STATES,
  SUPPLY_ITEMS,
  type SupplyItem,
} from '../data/content'
import { RadioMascot, SupplyGlyph } from '../components/Mascot'
import {
  Button,
  Card,
  ConfirmDialog,
  IconButton,
  Modal,
  PageHeader,
  ProgressBar,
  Segmented,
  Tag,
  Toggle,
} from '../components/ui'
import type { AppExport, OjId, ThinkingLevel, ThemeMode } from '../lib/types'

function AchievementIcon({ icon, unlocked }: { icon: string; unlocked: boolean }) {
  return (
    <span className={clsx('achievement-icon', unlocked && 'is-on')}>
      <SupplyGlyph icon={icon} size={21} />
    </span>
  )
}

export function Me() {
  const { settings, updateSettings, toggleTheme, pushToast } = useApp()
  const stats = useLiveQuery(() => getStats(), [settings.xp])
  const memories = useLiveQuery(() => db.memories.orderBy('createdAt').reverse().toArray(), [])
  const claims = useLiveQuery(() => db.dailyClaims.toArray(), [settings.xp])
  const level = levelInfo(settings.xp)
  const owned = new Set((claims || []).map((c) => c.itemId))

  const [keyDraft, setKeyDraft] = useState(settings.apiKey)
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(settings.nickname || '旅行者')
  const [newMemory, setNewMemory] = useState('')
  const [collectionItem, setCollectionItem] = useState<SupplyItem | null>(null)
  const [importPending, setImportPending] = useState<AppExport | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearBusy, setClearBusy] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null)
  const [standalone, setStandalone] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setKeyDraft(settings.apiKey)
    setNameDraft(settings.nickname || '旅行者')
  }, [settings.apiKey, settings.nickname])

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
    if (!key) { setKeyMsg({ ok: false, text: '密钥不能空着。' }); return }
    setTesting(true)
    setKeyMsg(null)
    try {
      const result = await testConnection({ apiKey: key, baseUrl: settings.baseUrl, model: settings.model })
      if (result.ok) {
        await updateSettings({ apiKey: key })
        setKeyMsg({ ok: true, text: '接通了。电台有信号。' })
        toast('密钥保存好了。', 'success')
      } else {
        setKeyMsg({ ok: false, text: result.message })
      }
    } catch (err) {
      setKeyMsg({ ok: false, text: err instanceof Error ? err.message : '没连上。' })
    } finally {
      setTesting(false)
    }
  }

  const saveName = async () => {
    const value = nameDraft.trim().slice(0, 20) || '旅行者'
    await updateSettings({ nickname: value })
    setEditingName(false)
    toast('称呼改好了。', 'success')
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
    toast('记下了。', 'success')
  }

  const removeMemory = async (id: string) => {
    await db.memories.delete(id)
    toast('删掉了。', 'success')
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
      a.download = `denpa-backup-${todayStr()}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 2000)
      toast('备份导出了。文件在下载里。', 'success')
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '导出失败了。', kind: 'error' })
    }
  }

  const pickImport = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as AppExport
      if (parsed.app !== 'denpa-studyroom' || !parsed.tables) throw new Error('这不是电波自习室的备份文件。')
      setImportPending(parsed)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '这个文件读不了。', kind: 'error' })
    }
  }

  const confirmImport = async () => {
    if (!importPending) return
    setImportBusy(true)
    try {
      await importBackup(importPending, true)
      toast('导入好了。正在重新打开自习室……', 'success')
      window.setTimeout(() => window.location.reload(), 700)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '导入失败了。', kind: 'error' })
      setImportBusy(false)
    }
  }

  const clearAll = async () => {
    setClearBusy(true)
    try {
      await clearAllStudyData(true)
      toast('清空了。密钥和主题保留，其他重新开始。', 'success')
      window.setTimeout(() => window.location.reload(), 700)
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '清空失败了。', kind: 'error' })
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
        text: '浏览器菜单里找“添加到主屏幕”或“安装应用”。iPhone 是分享 → 添加到主屏幕。',
        kind: 'info',
        duration: 6000,
      })
    }
  }

  const unlocked = new Set(settings.unlockedAchievements || [])
  const unlockedCount = ACHIEVEMENTS.filter((a) => unlocked.has(a.id)).length
  const isIos = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)

  return (
    <div className="me-page page-enter">
      <PageHeader eyebrow="PROFILE" title="我的" sub="你的频道、你的记录、你的偏好。数据默认只在这台设备上。" />

      <Card className="profile-card">
        <div className="profile-art"><RadioMascot size={155} /></div>
        <div className="profile-main">
          <div className="profile-top">
            <div>
              {editingName ? (
                <div className="inline-field">
                  <input className="input" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={20} autoFocus />
                  <Button variant="outline" size="sm" onClick={saveName}>保存</Button>
                  <IconButton label="取消" onClick={() => { setEditingName(false); setNameDraft(settings.nickname || '旅行者') }}><X size={16} /></IconButton>
                </div>
              ) : (
                <div className="profile-name-row">
                  <h1>{settings.nickname || '旅行者'}</h1>
                  <IconButton label="改称呼" onClick={() => setEditingName(true)}><Pencil size={15} /></IconButton>
                </div>
              )}
              <div className="profile-level-line">
                <span className="mono">Lv.{level.level}</span>
                <strong>{level.title}</strong>
                <span className="mono muted">{settings.xp} 电波值</span>
              </div>
              <p className="profile-line">{level.line}</p>
            </div>
            <div className="profile-level-badge">
              <span className="mono">Lv.{level.level}</span>
            </div>
          </div>
          <div className="profile-xp">
            <ProgressBar value={level.progress * 100} />
            <span className="mono">{level.currentXp} / {level.levelSpan} XP</span>
          </div>
          <div className="profile-stats">
            <div><strong>{stats?.tasksDone ?? 0}</strong><span>做完的任务</span></div>
            <div><strong>{formatDuration(stats?.focusMinutes ?? 0).replace(' ', '')}</strong><span>专注时长</span></div>
            <div><strong>{stats?.notes ?? 0}</strong><span>笔记</span></div>
            <div><strong>{stats?.currentStreak ?? 0}</strong><span>连续天数</span></div>
            <div><strong>{stats?.reviewReps ?? 0}</strong><span>次复习</span></div>
            <div><strong>{stats?.gradings ?? 0}</strong><span>份批改</span></div>
          </div>
        </div>
      </Card>

      {!standalone && (
        <Card className="install-card">
          <div className="install-icon"><Smartphone size={22} /></div>
          <div className="install-main">
            <div className="eyebrow mono">INSTALL</div>
            <h3>装到手机桌面，用起来像 App。</h3>
            <p>{isIos ? 'iPhone：Safari 打开 → 点底部分享 → 添加到主屏幕。' : '安卓：浏览器菜单 → 添加到主屏幕 / 安装应用。电脑上也有安装按钮。'}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void install()}>{installPrompt ? '添加到桌面' : '怎么装'}</Button>
        </Card>
      )}

      <section className="me-section">
        <div className="section-head">
          <div>
            <div className="eyebrow mono">COLLECTION</div>
            <h2 className="section-title">补给收藏 <span className="mono section-count">{owned.size} / {SUPPLY_ITEMS.length}</span></h2>
            <p className="section-sub">做完三件日常，每天能拆一个。都是些没什么用、但看着还行的小东西。</p>
          </div>
        </div>
        <div className="supply-grid">
          {SUPPLY_ITEMS.map((item) => {
            const has = owned.has(item.id)
            return (
              <button
                key={item.id}
                type="button"
                className={clsx('supply-tile', has && 'is-owned')}
                onClick={() => { if (has) setCollectionItem(item) }}
                aria-label={has ? item.name : '还没找到的补给'}
              >
                <span className="supply-tile-icon">{has ? <SupplyGlyph icon={item.icon} size={26} /> : <Gift size={22} />}</span>
                <span className="supply-tile-name">{has ? item.name : '？？？'}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <div className="eyebrow mono">ACHIEVEMENTS</div>
            <h2 className="section-title">成就 <span className="mono section-count">{unlockedCount} / {ACHIEVEMENTS.length}</span></h2>
            <p className="section-sub">不是 KPI。只是给走到这里的你，留几个小印章。</p>
          </div>
        </div>
        <div className="achievement-grid">
          {ACHIEVEMENTS.map((a) => {
            const has = unlocked.has(a.id)
            return (
              <article key={a.id} className={clsx('achievement-card', has && 'is-unlocked')}>
                <AchievementIcon icon={a.icon} unlocked={has} />
                <div>
                  <h3>{has ? a.title : '？？？'}</h3>
                  <p>{has ? a.line : a.description}</p>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <div className="eyebrow mono">MODEL & KEY</div>
            <h2 className="section-title">AI 连接</h2>
            <p className="section-sub">Key 只保存在这台设备的浏览器里，只用于直接请求 DeepSeek。不会发到别的地方。</p>
          </div>
        </div>
        <Card className="settings-card">
          <div className="settings-row">
            <div className="settings-label"><KeyRound size={17} /><span>DeepSeek API 密钥</span></div>
            <div className="key-field">
              <div className="key-input-wrap">
                <input
                  className="input mono"
                  type={showKey ? 'text' : 'password'}
                  value={keyDraft}
                  onChange={(e) => { setKeyDraft(e.target.value); setKeyMsg(null) }}
                  placeholder="sk-..."
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="DeepSeek API 密钥"
                />
                <button type="button" className="key-eye" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? '隐藏密钥' : '显示密钥'}>
                  {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              <div className="settings-actions">
                <Button variant="outline" size="sm" onClick={saveKey} loading={testing}>保存并测试</Button>
                <span className="muted small">密钥等于密码，别发给别人。</span>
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
                <option value="deepseek-flash">DeepSeek-V4.1-Flash（推荐，支持看图）</option>
                <option value="deepseek-v4-pro">DeepSeek-V4-Pro（纯文本，不支持看图）</option>
              </select>
              <p className="field-hint">判作业和图片答疑请用 Flash。Pro 只适合纯文字难题。</p>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><RefreshCw size={17} /><span>默认思考强度</span></div>
            <div className="settings-control">
              <Segmented<ThinkingLevel>
                value={settings.thinking}
                onChange={(value) => void updateSettings({ thinking: value })}
                options={[
                  { value: 'off', label: '快速', title: '不思考，最快' },
                  { value: 'low', label: '标准', title: '默认，稳一点' },
                  { value: 'high', label: '深入', title: '难题用，慢一点' },
                ]}
                size="sm"
                ariaLabel="思考强度"
              />
              <p className="field-hint">影响答疑速度和质量。排课、批改作业会固定用更深一档，不受这里影响。</p>
            </div>
          </div>
        </Card>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <div className="eyebrow mono">PREFERENCES</div>
            <h2 className="section-title">偏好与节奏</h2>
            <p className="section-sub">这些会直接进小灯的提示词。改完下一次对话就生效。</p>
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
                  { value: 'guide', label: '带着想' },
                  { value: 'direct', label: '直接讲' },
                ]}
                size="sm"
                ariaLabel="默认答疑模式"
              />
              <p className="field-hint">每次新对话的初始模式。聊天里随时能切。</p>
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
            <div className="settings-label"><Gift size={17} /><span>电波与激励</span></div>
            <div className="settings-control">
              <Toggle
                checked={settings.gamification}
                onChange={(v) => void updateSettings({ gamification: v })}
                label="显示今日日常、补给和挑战"
                hint="不想看游戏化内容时关掉。电波值和任务不受影响。"
              />
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label"><RefreshCw size={17} /><span>自动调频</span></div>
            <div className="settings-control">
              <Toggle
                checked={settings.autoAdapt}
                onChange={(v) => void updateSettings({ autoAdapt: v })}
                label="打卡不理想时，自动重排明天及以后"
                hint="只做了一半、没做、或难度 ≥ 4 时触发。只改未来，今天的已完成任务不动；会弹出调整说明，可撤销。"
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
                hint="也可以随时在聊天右上角手动整理。关掉后只手动整理。"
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
              <p className="field-hint">排规划、排今日任务时会参考。规划页里每次也能单独改。</p>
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
              <p className="field-hint">找 OJ 题时默认从这些里面选。至少留一个。</p>
            </div>
          </div>
        </Card>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <div className="eyebrow mono">MEMORY</div>
            <h2 className="section-title">小灯记住的事 <span className="mono section-count">{memories?.length ?? 0}</span></h2>
            <p className="section-sub">你说“以后……”“记住……”时，小灯会往这里放。不想让它记的，删掉就行。</p>
          </div>
        </div>
        <Card className="memory-card">
          {(memories || []).length === 0 ? (
            <p className="muted">还没有。可以在这里加一条，或者在聊天里直接说“记住……”。</p>
          ) : (
            <div className="memory-list">
              {(memories || []).map((m) => (
                <div key={m.id} className="memory-row">
                  <span className="memory-kind mono">{m.kind === 'preference' ? '偏好' : m.kind === 'style' ? '说话方式' : m.kind === 'goal' ? '目标' : '事实'}</span>
                  <p>{m.text}</p>
                  <IconButton label="删掉这条记忆" onClick={() => void removeMemory(m.id)}><X size={15} /></IconButton>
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
            <Button variant="outline" icon={<Plus size={15} />} onClick={() => void addMemory()} disabled={!newMemory.trim()}>记住</Button>
          </div>
        </Card>
      </section>

      <section className="me-section">
        <div className="section-head">
          <div>
            <div className="eyebrow mono">DATA</div>
            <h2 className="section-title">数据与备份</h2>
            <p className="section-sub">所有对话、日程、任务、笔记都存在这台设备的浏览器里。换手机前先导出；新设备导入后接着用。密钥不会写进备份。</p>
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
          <p className="muted small">导出文件包含除密钥以外的所有数据。导入会覆盖当前设备上的数据，但保留当前密钥。导入或清空后会重新载入页面。</p>
        </Card>
      </section>

      <Card className="about-card">
        <div className="about-mark"><RadioMascot size={110} /></div>
        <div>
          <div className="eyebrow mono">电波自习室 · V1.0</div>
          <p>一间很小的自习室。灯亮着，收音机只有沙沙声。</p>
          <p className="muted small">AI 由 DeepSeek 提供。聊天内容会发给 DeepSeek 用于生成回答；密钥只保存在本机。数据不经过任何中间服务器。</p>
        </div>
      </Card>

      <Modal open={!!collectionItem} onClose={() => setCollectionItem(null)} size="sm" hideClose>
        {collectionItem && (
          <div className="supply-modal">
            <div className="eyebrow mono">补给收藏 · {owned.size} / {SUPPLY_ITEMS.length}</div>
            <div className="supply-art"><SupplyGlyph icon={collectionItem.icon} size={58} /></div>
            <h2 className="supply-name">{collectionItem.name}</h2>
            <p className="supply-flavor">{collectionItem.flavor}</p>
            <Button onClick={() => setCollectionItem(null)}>收好</Button>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!importPending}
        title="导入这份备份？"
        text={importPending ? `备份时间：${formatTimestamp(importPending.exportedAt)}。导入会覆盖当前设备上的对话、日程、任务、笔记、规划和偏好。当前密钥会保留。` : ''}
        confirmLabel="覆盖并导入"
        danger
        loading={importBusy}
        onConfirm={() => void confirmImport()}
        onCancel={() => setImportPending(null)}
      />

      <ConfirmDialog
        open={clearOpen}
        title="清空全部数据？"
        text="对话、日程、任务、规划、笔记、复习、收藏和电波值都会清掉，找不回来。密钥和主题会保留。建议先导出备份。"
        confirmLabel="全部清空"
        danger
        loading={clearBusy}
        onConfirm={() => void clearAll()}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  )
}
