import Dexie from 'dexie'
import { db, DEFAULT_SETTINGS, getSettings, updateSettings } from './db'
import type { AppSettings, SyncConfig } from './types'

/**
 * 手机 ↔ 电脑同步。
 *
 * 数据在浏览器里压缩、用同步码里的随机密钥加密，再存进用户 GitHub 账号里的一个
 * 私有 Gist。GitHub 只能看到密文；同步码里同时含有 Gist ID、加密密钥和一枚只开
 * Gists 权限的 Fine-grained token，所以同步码等同于密码。
 */

const GH_API = 'https://api.github.com'
const META_FILE = 'meta.json'
const CHUNK_PREFIX = 'c'
const CHUNK_SIZE = 700_000
const MAX_CHUNKS = 60
const CODE_PREFIX = 'gh1'
const TOKEN_PATTERN = /^github_pat_[A-Za-z0-9_]+$/
// 线上只接受 Fine-grained token（github_pat_），避免用户误贴带 repo 权限的旧 token。
const FINE_GRAINED_ONLY = true

const DATA_TABLES = [
  'memories',
  'conversations',
  'messages',
  'schedule',
  'tasks',
  'checkins',
  'plans',
  'skills',
  'reviewItems',
  'problemSets',
  'notes',
  'focusSessions',
  'dailyClaims',
] as const

type DataTable = (typeof DATA_TABLES)[number]

interface RemoteMeta {
  v: 1
  updatedAt: number
  deviceId: string
  chunks: number
  compressed: boolean
}

interface SnapshotPayload {
  app: 'denpa-studyroom-sync'
  version: 1
  updatedAt: number
  deviceId: string
  settings: Partial<AppSettings>
  tables: Record<DataTable, unknown[]>
}

export interface SyncResult {
  action: 'pushed' | 'pulled' | 'none' | 'conflict'
  message: string
  reload?: boolean
}

let applyingRemote = false
let suppressDirty = false
let lastApplyAt = 0
let autoStarted = false
let pushTimer: number | null = null
let pushing = false
let pulling = false

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(text: string): Uint8Array {
  const normalized = text.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function makeSyncCode(gistId: string, secret: string, token: string): string {
  return `${CODE_PREFIX}|${gistId}|${secret}|${token}`
}

function parseSyncCode(code: string): { gistId: string; secret: string; token: string } | null {
  const parts = code.trim().split('|')
  if (parts.length !== 4 || parts[0] !== CODE_PREFIX) return null
  if (!/^[a-f0-9]{20,40}$/i.test(parts[1])) return null
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(parts[2])) return null
  if (!TOKEN_PATTERN.test(parts[3])) return null
  return { gistId: parts[1], secret: parts[2], token: parts[3] }
}

export function getSyncCode(sync?: SyncConfig): string {
  if (!sync?.gistId || !sync?.key || !sync?.token) return ''
  return makeSyncCode(sync.gistId, sync.key, sync.token)
}

function cryptoReady(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle
}

async function deriveKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode('studyroom-sync-v2'),
      iterations: 120_000,
      hash: 'SHA-256',
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function gzip(text: string): Promise<Uint8Array | null> {
  const Ctor = (globalThis as unknown as { CompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array> }).CompressionStream
  if (!Ctor) return null
  try {
    const stream = new Blob([text]).stream().pipeThrough(new Ctor('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>)
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return null
  }
}

async function gunzip(bytes: Uint8Array): Promise<string> {
  const Ctor = (globalThis as unknown as { DecompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array> }).DecompressionStream
  if (!Ctor) throw new Error('当前浏览器不支持解压同步数据，请更新浏览器。')
  const stream = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(new Ctor('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>)
  return new Response(stream).text()
}

async function encrypt(text: string, secret: string): Promise<{ payload: string; compressed: boolean }> {
  const key = await deriveKey(secret)
  const compressed = await gzip(text)
  const raw = compressed || new TextEncoder().encode(text)
  const iv = randomBytes(12)
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as unknown as BufferSource }, key, raw as unknown as BufferSource))
  return { payload: toBase64Url(iv) + '.' + toBase64Url(encrypted), compressed: !!compressed }
}

async function decrypt(payload: string, compressed: boolean, secret: string): Promise<string> {
  const [ivPart, dataPart] = payload.split('.')
  if (!ivPart || !dataPart) throw new Error('同步数据格式损坏。')
  const key = await deriveKey(secret)
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(ivPart) as unknown as BufferSource }, key, fromBase64Url(dataPart) as unknown as BufferSource))
  return compressed ? gunzip(raw) : new TextDecoder().decode(raw)
}

async function ghError(res: Response): Promise<string> {
  let detail = ''
  try {
    const body = await res.json() as { message?: string }
    detail = body.message || ''
  } catch {
    // ignore
  }
  if (res.status === 401) return 'GitHub 令牌无效或已过期。请检查后重试。'
  if (res.status === 403) {
    if (/rate limit/i.test(detail)) return 'GitHub API 请求太频繁，请稍后再试。'
    return 'GitHub 拒绝访问：请确认令牌只开了 Gists 权限，并且有读取/写入权限。'
  }
  if (res.status === 404) return '找不到同步用的 Gist，可能已被删除。'
  if (res.status === 422) return 'GitHub 拒绝了数据：内容可能过大。'
  return `GitHub 请求失败（${res.status}${detail ? `：${detail}` : ''}）。`
}

async function ghFetch(method: string, path: string, token: string, body?: unknown): Promise<Response> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 30_000)
  try {
    return await fetch(`${GH_API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    })
  } finally {
    window.clearTimeout(timer)
  }
}

async function readRaw(url: string): Promise<string> {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error('读取同步 Gist 的内容失败。')
  return res.text()
}

async function getGistFiles(token: string, gistId: string): Promise<Record<string, string> | null> {
  const res = await ghFetch('GET', `/gists/${gistId}`, token)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(await ghError(res))
  const data = await res.json() as { files?: Record<string, { content?: string; truncated?: boolean; raw_url?: string }> }
  const out: Record<string, string> = {}
  for (const [name, file] of Object.entries(data.files || {})) {
    if (typeof file.content === 'string' && !file.truncated) out[name] = file.content
    else if (file.raw_url) out[name] = await readRaw(file.raw_url)
  }
  return out
}

async function readRemoteMeta(token: string, gistId: string): Promise<RemoteMeta | null> {
  const files = await getGistFiles(token, gistId)
  if (!files) return null
  const raw = files[META_FILE]
  if (!raw?.trim()) return null
  const meta = JSON.parse(raw) as RemoteMeta
  if (!meta || meta.v !== 1 || typeof meta.chunks !== 'number') return null
  return meta
}

function splitChunks(payload: string): string[] {
  const chunks: string[] = []
  for (let i = 0; i < payload.length; i += CHUNK_SIZE) chunks.push(payload.slice(i, i + CHUNK_SIZE))
  if (chunks.length === 0) chunks.push('')
  return chunks
}

async function createGist(token: string, files: Record<string, { content: string }>): Promise<string> {
  const res = await ghFetch('POST', '/gists', token, {
    description: '自习室加密同步数据',
    public: false,
    files,
  })
  if (!res.ok) throw new Error(await ghError(res))
  const data = await res.json() as { id?: string }
  if (!data.id) throw new Error('GitHub 没有返回 Gist ID。')
  return data.id
}

async function updateGist(token: string, gistId: string, oldChunks: number, nextMeta: RemoteMeta, chunks: string[]): Promise<void> {
  const files: Record<string, { content: string } | null> = {
    [META_FILE]: { content: JSON.stringify(nextMeta) },
  }
  for (let i = 0; i < chunks.length; i++) files[`${CHUNK_PREFIX}${i}`] = { content: chunks[i] }
  for (let i = chunks.length; i < oldChunks; i++) files[`${CHUNK_PREFIX}${i}`] = null
  const res = await ghFetch('PATCH', `/gists/${gistId}`, token, { files })
  if (!res.ok) throw new Error(await ghError(res))
}

async function hasLocalData(): Promise<boolean> {
  const counts = await Promise.all([
    db.conversations.count(),
    db.tasks.count(),
    db.schedule.count(),
    db.plans.count(),
    db.notes.count(),
    db.reviewItems.count(),
    db.problemSets.count(),
    db.memories.count(),
    db.skills.count(),
    db.focusSessions.count(),
  ])
  return counts.some((n) => n > 0)
}

async function buildSnapshot(settings: AppSettings, deviceId: string): Promise<string> {
  const safe = { ...settings } as Partial<AppSettings>
  delete safe.apiKey
  delete safe.sync
  const tables = {} as Record<DataTable, unknown[]>
  for (const table of DATA_TABLES) {
    tables[table] = await (db[table] as unknown as { toArray: () => Promise<unknown[]> }).toArray()
  }
  const payload: SnapshotPayload = {
    app: 'denpa-studyroom-sync',
    version: 1,
    updatedAt: Date.now(),
    deviceId,
    settings: safe,
    tables,
  }
  return JSON.stringify(payload)
}

async function applyRemote(settings: AppSettings, payload: SnapshotPayload, meta: RemoteMeta): Promise<AppSettings> {
  const current = await getSettings()
  const nextSync: SyncConfig = {
    ...(current.sync as SyncConfig),
    lastRemoteAt: meta.updatedAt,
    lastSyncAt: Date.now(),
    dirty: false,
    conflict: false,
  }
  applyingRemote = true
  suppressDirty = true
  try {
    await db.transaction('rw', [...DATA_TABLES.map((name) => db[name]), db.settings], async () => {
      for (const table of DATA_TABLES) {
        await (db[table] as unknown as { clear: () => Promise<void> }).clear()
      }
      for (const table of DATA_TABLES) {
        const rows = Array.isArray(payload.tables?.[table]) ? payload.tables[table] : []
        if (rows.length) await (db[table] as unknown as { bulkPut: (rows: unknown[]) => Promise<void> }).bulkPut(rows)
      }
      const merged: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...(payload.settings || {}),
        id: 'app',
        apiKey: current.apiKey,
        sync: nextSync,
        updatedAt: Date.now(),
      }
      await db.settings.put(merged)
    })
  } finally {
    applyingRemote = false
    suppressDirty = false
    lastApplyAt = Date.now()
  }
  return getSettings()
}

async function fetchRemote(settings: AppSettings): Promise<{ meta: RemoteMeta; payload: SnapshotPayload } | null> {
  const sync = settings.sync
  if (!sync?.enabled || sync.provider !== 'gist' || !sync.gistId || !sync.key || !sync.token) return null
  const files = await getGistFiles(sync.token, sync.gistId)
  if (!files) return null
  const rawMeta = files[META_FILE]
  if (!rawMeta?.trim()) return null
  const meta = JSON.parse(rawMeta) as RemoteMeta
  if (!meta || meta.v !== 1 || typeof meta.chunks !== 'number') return null
  const parts: string[] = []
  for (let i = 0; i < meta.chunks; i++) {
    const chunk = files[`${CHUNK_PREFIX}${i}`]
    if (typeof chunk !== 'string') throw new Error(`同步数据缺少分块 ${i + 1}/${meta.chunks}。`)
    parts.push(chunk)
  }
  const text = await decrypt(parts.join(''), meta.compressed, sync.key)
  const payload = JSON.parse(text) as SnapshotPayload
  if (payload.app !== 'denpa-studyroom-sync') throw new Error('同步码对应的数据不属于这个应用。')
  return { meta, payload }
}

async function updateSync(settings: AppSettings, patch: Partial<SyncConfig>): Promise<AppSettings> {
  const next: SyncConfig = {
    ...(settings.sync as SyncConfig),
    ...patch,
  }
  suppressDirty = true
  try {
    return await updateSettings({ sync: next })
  } finally {
    suppressDirty = false
  }
}

export function markSyncDirty(): void {
  void (async () => {
    if (applyingRemote || suppressDirty || Date.now() - lastApplyAt < 1500) return
    const settings = await getSettings()
    if (!settings.sync?.enabled || settings.sync.provider !== 'gist' || settings.sync.conflict) return
    if (!settings.sync.dirty) await updateSync(settings, { dirty: true })
    schedulePush()
  })()
}

function schedulePush(delay = 1800): void {
  if (pushTimer) window.clearTimeout(pushTimer)
  pushTimer = window.setTimeout(() => {
    pushTimer = null
    void pushLocal({ auto: true }).catch(() => undefined)
  }, delay)
}

export async function pushLocal(options: { force?: boolean; auto?: boolean } = {}): Promise<SyncResult> {
  if (pushing) return { action: 'none', message: '正在同步中。' }
  const settings = await getSettings()
  const sync = settings.sync
  if (!sync?.enabled || sync.provider !== 'gist' || !sync.gistId || !sync.key || !sync.token) return { action: 'none', message: '没有开启同步。' }
  if (!cryptoReady()) return { action: 'none', message: '需要 HTTPS 或 localhost 才能加密同步。' }
  pushing = true
  try {
    const remoteMeta = await readRemoteMeta(sync.token, sync.gistId)
    const remoteNewer = !!remoteMeta && remoteMeta.updatedAt > (sync.lastRemoteAt || 0)
    if (remoteNewer && !options.force && remoteMeta && remoteMeta.deviceId !== sync.deviceId) {
      await updateSync(settings, { conflict: true, dirty: true })
      return { action: 'conflict', message: '云端有另一台设备的更新。请选择“上传本机”或“从云端恢复”。' }
    }
    const text = await buildSnapshot(await getSettings(), sync.deviceId)
    const { payload, compressed } = await encrypt(text, sync.key)
    const chunks = splitChunks(payload)
    if (chunks.length > MAX_CHUNKS) throw new Error('本机数据太大，暂时无法同步；可以先导出备份，或清理一些含图片的旧对话。')
    const meta: RemoteMeta = {
      v: 1,
      updatedAt: Math.max(Date.now(), (remoteMeta?.updatedAt || 0) + 1),
      deviceId: sync.deviceId,
      chunks: chunks.length,
      compressed,
    }
    await updateGist(sync.token, sync.gistId, remoteMeta?.chunks || 0, meta, chunks)
    await updateSync(await getSettings(), {
      dirty: false,
      conflict: false,
      lastRemoteAt: meta.updatedAt,
      lastSyncAt: Date.now(),
    })
    return { action: 'pushed', message: '已上传到云端。' }
  } catch (err) {
    return { action: 'none', message: err instanceof Error ? err.message : '同步失败。' }
  } finally {
    pushing = false
  }
}

export async function pullLocal(options: { reload?: boolean } = {}): Promise<SyncResult> {
  if (pulling) return { action: 'none', message: '正在同步中。' }
  const settings = await getSettings()
  const sync = settings.sync
  if (!sync?.enabled || sync.provider !== 'gist' || !sync.gistId || !sync.key || !sync.token) return { action: 'none', message: '没有开启同步。' }
  if (!cryptoReady()) return { action: 'none', message: '需要 HTTPS 或 localhost 才能解密同步数据。' }
  pulling = true
  try {
    const remote = await fetchRemote(settings)
    if (!remote) return { action: 'none', message: '云端还没有数据。' }
    await applyRemote(settings, remote.payload, remote.meta)
    return { action: 'pulled', message: '已从云端恢复。', reload: !!options.reload }
  } catch (err) {
    return { action: 'none', message: err instanceof Error ? err.message : '同步失败。' }
  } finally {
    pulling = false
  }
}

export async function syncNow(): Promise<SyncResult> {
  const settings = await getSettings()
  const sync = settings.sync
  if (!sync?.enabled || sync.provider !== 'gist') return { action: 'none', message: '没有开启同步。' }
  if (!sync.gistId || !sync.key || !sync.token) return { action: 'none', message: '同步配置不完整，请重新开启同步。' }
  const remote = await fetchRemote(settings).catch((err) => {
    throw err instanceof Error ? err : new Error('读取云端失败。')
  })
  if (remote) {
    const remoteNewer = remote.meta.updatedAt > (sync.lastRemoteAt || 0)
    if (remoteNewer && remote.meta.deviceId !== sync.deviceId) {
      if (sync.dirty || sync.conflict) {
        await updateSync(settings, { conflict: true })
        return { action: 'conflict', message: '两台设备都有新改动。请选择上传本机或从云端恢复。' }
      }
      await applyRemote(settings, remote.payload, remote.meta)
      return { action: 'pulled', message: '已更新为云端数据。', reload: true }
    }
  }
  if (sync.dirty || !remote) return pushLocal()
  return { action: 'none', message: '已是最新。' }
}

export async function pushForce(): Promise<SyncResult> {
  return pushLocal({ force: true })
}

export async function pullForce(): Promise<SyncResult> {
  return pullLocal({ reload: true })
}

export async function createSync(tokenInput: string): Promise<{ code: string; result: SyncResult }> {
  if (!cryptoReady()) throw new Error('同步需要 HTTPS 或 localhost。')
  const token = tokenInput.trim()
  if (!TOKEN_PATTERN.test(token)) throw new Error('令牌格式不对。请创建 Fine-grained token，并以 github_pat_ 开头。')
  if (FINE_GRAINED_ONLY && !token.startsWith('github_pat_')) {
    throw new Error('请使用 Fine-grained token（github_pat_ 开头），并只开放 Gists 权限。')
  }
  suppressDirty = true
  try {
    const settings = await getSettings()
    const secret = toBase64Url(randomBytes(32))
    const deviceId = crypto.randomUUID()
    const text = await buildSnapshot(settings, deviceId)
    const { payload, compressed } = await encrypt(text, secret)
    const chunks = splitChunks(payload)
    if (chunks.length > MAX_CHUNKS) throw new Error('本机数据太大，暂时无法同步；可以先导出备份，或清理一些含图片的旧对话。')
    const meta: RemoteMeta = { v: 1, updatedAt: Date.now(), deviceId, chunks: chunks.length, compressed }
    const files: Record<string, { content: string }> = { [META_FILE]: { content: JSON.stringify(meta) } }
    for (let i = 0; i < chunks.length; i++) files[`${CHUNK_PREFIX}${i}`] = { content: chunks[i] }
    const gistId = await createGist(token, files)
    const sync: SyncConfig = {
      enabled: true,
      provider: 'gist',
      gistId,
      token,
      key: secret,
      deviceId,
      lastRemoteAt: meta.updatedAt,
      lastSyncAt: Date.now(),
      dirty: false,
      conflict: false,
    }
    await updateSettings({ sync })
    return { code: makeSyncCode(gistId, secret, token), result: { action: 'pushed', message: '已创建同步，并上传了本机数据。' } }
  } finally {
    suppressDirty = false
    lastApplyAt = Date.now()
  }
}

export async function connectSync(code: string): Promise<SyncResult> {
  const parsed = parseSyncCode(code)
  if (!parsed) return { action: 'none', message: '同步码格式不对。请确认复制了完整的同步码。' }
  if (FINE_GRAINED_ONLY && !parsed.token.startsWith('github_pat_')) return { action: 'none', message: '请使用 Fine-grained token 创建的同步码。' }
  if (!cryptoReady()) return { action: 'none', message: '同步需要 HTTPS 或 localhost。' }
  suppressDirty = true
  try {
    const settings = await getSettings()
    const next: SyncConfig = {
      enabled: true,
      provider: 'gist',
      gistId: parsed.gistId,
      token: parsed.token,
      key: parsed.secret,
      deviceId: crypto.randomUUID(),
      dirty: false,
      conflict: false,
    }
    const remote = await fetchRemote({ ...settings, sync: next })
    if (!remote) return { action: 'none', message: '找不到这个同步 Gist，可能已被删除，或同步码不完整。' }
    await updateSettings({ sync: next })
    await applyRemote(await getSettings(), remote.payload, remote.meta)
    return { action: 'pulled', message: '已连接，并用云端数据覆盖本机。', reload: true }
  } catch (err) {
    return { action: 'none', message: err instanceof Error ? err.message : '连接同步失败。' }
  } finally {
    suppressDirty = false
    lastApplyAt = Date.now()
  }
}

export async function disableSync(): Promise<void> {
  suppressDirty = true
  try {
    await updateSettings({ sync: undefined })
  } finally {
    suppressDirty = false
    lastApplyAt = Date.now()
  }
}

export async function bootSync(): Promise<void> {
  const settings = await getSettings()
  const sync = settings.sync
  // 旧版 KVdb 同步已停用：清掉旧配置，避免继续往只读/过期的桶里写。
  if (sync?.enabled && sync.provider !== 'gist') {
    suppressDirty = true
    try { await updateSettings({ sync: undefined }) } finally { suppressDirty = false; lastApplyAt = Date.now() }
    startSyncAuto()
    return
  }
  if (!sync?.enabled || !sync.gistId || !sync.key || !sync.token) {
    startSyncAuto()
    return
  }
  try {
    const remote = await fetchRemote(settings)
    if (remote) {
      const remoteNewer = remote.meta.updatedAt > (sync.lastRemoteAt || 0)
      const localHasData = await hasLocalData()
      if (remoteNewer && !sync.dirty && (!localHasData || sync.lastRemoteAt)) {
        await applyRemote(settings, remote.payload, remote.meta)
      } else if (remoteNewer && remote.meta.deviceId !== sync.deviceId && (sync.dirty || localHasData)) {
        await updateSync(settings, { conflict: true })
      } else if (sync.dirty) {
        await pushLocal({ auto: true })
      }
    } else if (await hasLocalData()) {
      await pushLocal({ force: true })
    }
  } catch {
    // 同步失败不影响本地使用。
  }
  startSyncAuto()
}

function isEditing(): boolean {
  if (typeof document === 'undefined') return false
  if (document.querySelector('.modal-backdrop')) return true
  const el = document.activeElement
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable
}

async function autoPull(): Promise<void> {
  if (document.visibilityState !== 'visible' || isEditing()) return
  if (pushing || pulling) return
  const settings = await getSettings()
  const sync = settings.sync
  if (!sync?.enabled || sync.provider !== 'gist' || sync.dirty || sync.conflict || !sync.gistId || !sync.token) return
  try {
    const remote = await fetchRemote(settings)
    if (remote && remote.meta.updatedAt > (sync.lastRemoteAt || 0) && remote.meta.deviceId !== sync.deviceId) {
      await applyRemote(settings, remote.payload, remote.meta)
    }
  } catch {
    // 静默失败，保留本地数据。
  }
}

export function startSyncAuto(): void {
  if (autoStarted || typeof window === 'undefined') return
  autoStarted = true
  try {
    Dexie.on('storagemutated', () => {
      if (!applyingRemote && !suppressDirty) markSyncDirty()
    })
  } catch {
    // 自动脏标记失败时，仍可通过“立即同步”手动上传。
  }
  const onVisible = () => { void autoPull() }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onVisible)
  window.setTimeout(onVisible, 2500)
  window.setInterval(() => { void autoPull() }, 15_000)
}

export function isSyncReady(): boolean {
  return cryptoReady()
}
