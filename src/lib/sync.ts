import Dexie from 'dexie'
import { db, DEFAULT_SETTINGS, getSettings, updateSettings } from './db'
import type { AppSettings, SyncConfig } from './types'

/**
 * 手机 ↔ 电脑同步。
 *
 * 数据在浏览器里压缩、用同步码加密，再放到 KVdb 的免费 JSON 桶里。
 * 服务器只能看到随机桶名、分块密文和更新时间，看不到内容。
 * 同步码同时包含桶 ID 和加密密钥，等同于密码。
 */

const KV_BASE = 'https://kvdb.io'
const META_KEY = 'meta'
const CHUNK_SIZE = 700_000
const MAX_CHUNKS = 60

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

function makeSyncCode(bucket: string, secret: string): string {
  return `ds1.${bucket}.${secret}`
}

function parseSyncCode(code: string): { bucket: string; secret: string } | null {
  const parts = code.trim().split('.')
  if (parts.length !== 3 || parts[0] !== 'ds1') return null
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(parts[1])) return null
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(parts[2])) return null
  return { bucket: parts[1], secret: parts[2] }
}

export function getSyncCode(sync?: SyncConfig): string {
  if (!sync?.bucket || !sync?.key) return ''
  return makeSyncCode(sync.bucket, sync.key)
}

function cryptoReady(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle
}

async function deriveKey(bucket: string, secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode(`studyroom-sync-v1:${bucket}`),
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

async function encrypt(text: string, bucket: string, secret: string): Promise<{ payload: string; compressed: boolean }> {
  const key = await deriveKey(bucket, secret)
  const compressed = await gzip(text)
  const raw = compressed || new TextEncoder().encode(text)
  const iv = randomBytes(12)
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as unknown as BufferSource }, key, raw as unknown as BufferSource))
  return { payload: toBase64Url(iv) + '.' + toBase64Url(encrypted), compressed: !!compressed }
}

async function decrypt(payload: string, compressed: boolean, bucket: string, secret: string): Promise<string> {
  const [ivPart, dataPart] = payload.split('.')
  if (!ivPart || !dataPart) throw new Error('同步数据格式损坏。')
  const key = await deriveKey(bucket, secret)
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(ivPart) as unknown as BufferSource }, key, fromBase64Url(dataPart) as unknown as BufferSource))
  return compressed ? gunzip(raw) : new TextDecoder().decode(raw)
}

async function kvRequest(method: string, bucket: string, key: string, body?: string): Promise<Response> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 25_000)
  try {
    return await fetch(`${KV_BASE}/${encodeURIComponent(bucket)}/${encodeURIComponent(key)}`, {
      method,
      body,
      headers: body !== undefined ? { 'Content-Type': 'text/plain; charset=utf-8' } : undefined,
      signal: controller.signal,
      cache: 'no-store',
    })
  } finally {
    window.clearTimeout(timer)
  }
}

async function createBucket(email: string): Promise<string> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 20_000)
  try {
    const res = await fetch(`${KV_BASE}/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim() }),
      signal: controller.signal,
    })
    const text = (await res.text()).trim()
    if (!res.ok || !/^[A-Za-z0-9_-]{8,64}$/.test(text)) {
      if (res.status === 500 || /email/i.test(text)) throw new Error('创建同步存储失败：请填一个有效的邮箱。')
      throw new Error('创建同步存储失败，请稍后再试。')
    }
    return text
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error('创建同步存储超时，请检查网络。')
    throw err
  } finally {
    window.clearTimeout(timer)
  }
}

async function readRemoteMeta(bucket: string): Promise<RemoteMeta | null> {
  const res = await kvRequest('GET', bucket, META_KEY)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`读取同步状态失败（${res.status}）。`)
  const text = await res.text()
  if (!text.trim()) return null
  const meta = JSON.parse(text) as RemoteMeta
  if (!meta || meta.v !== 1 || typeof meta.chunks !== 'number') return null
  return meta
}

async function readRemotePayload(bucket: string, meta: RemoteMeta): Promise<string> {
  const parts: string[] = []
  for (let i = 0; i < meta.chunks; i++) {
    const res = await kvRequest('GET', bucket, `c${i}`)
    if (!res.ok) throw new Error(`读取同步数据失败（分块 ${i + 1}/${meta.chunks}）。`)
    parts.push(await res.text())
  }
  return parts.join('')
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

async function buildSnapshot(settings: AppSettings): Promise<string> {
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
    deviceId: settings.sync?.deviceId || 'unknown',
    settings: safe,
    tables,
  }
  return JSON.stringify(payload)
}

async function putRemote(bucket: string, secret: string, meta: RemoteMeta, encrypted: string): Promise<number> {
  const chunks: string[] = []
  for (let i = 0; i < encrypted.length; i += CHUNK_SIZE) chunks.push(encrypted.slice(i, i + CHUNK_SIZE))
  if (chunks.length > MAX_CHUNKS) throw new Error('本机数据太大，暂时无法同步；可以先导出备份，或清理一些含图片的旧对话。')
  const old = await readRemoteMeta(bucket).catch(() => null)
  for (let i = 0; i < chunks.length; i++) {
    const res = await kvRequest('PUT', bucket, `c${i}`, chunks[i])
    if (!res.ok) throw new Error(`上传同步数据失败（分块 ${i + 1}/${chunks.length}，${res.status}）。`)
  }
  const nextMeta: RemoteMeta = { ...meta, chunks: chunks.length, updatedAt: Date.now() }
  const res = await kvRequest('PUT', bucket, META_KEY, JSON.stringify(nextMeta))
  if (!res.ok) throw new Error(`写入同步状态失败（${res.status}）。`)
  if (old && old.chunks > chunks.length) {
    for (let i = chunks.length; i < old.chunks; i++) {
      await kvRequest('DELETE', bucket, `c${i}`).catch(() => undefined)
    }
  }
  return nextMeta.updatedAt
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
  if (!sync?.enabled || !sync.bucket || !sync.key) return null
  const meta = await readRemoteMeta(sync.bucket)
  if (!meta) return null
  const encrypted = await readRemotePayload(sync.bucket, meta)
  const text = await decrypt(encrypted, meta.compressed, sync.bucket, sync.key)
  const payload = JSON.parse(text) as SnapshotPayload
  if (payload.app !== 'denpa-studyroom-sync') throw new Error('同步码对应的数据不属于这个应用。')
  return { meta, payload }
}

async function updateSync(settings: AppSettings, patch: Partial<SyncConfig>): Promise<AppSettings> {
  const next: SyncConfig = {
    ...(settings.sync || { enabled: true, bucket: '', key: '', deviceId: crypto.randomUUID() }),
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
    if (!settings.sync?.enabled || settings.sync.conflict) return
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
  if (!sync?.enabled || !sync.bucket || !sync.key) return { action: 'none', message: '没有开启同步。' }
  if (!cryptoReady()) return { action: 'none', message: '需要 HTTPS 或 localhost 才能加密同步。' }
  pushing = true
  try {
    const remoteMeta = sync.lastRemoteAt ? await readRemoteMeta(sync.bucket).catch(() => null) : null
    const remoteNewer = !!remoteMeta && remoteMeta.updatedAt > (sync.lastRemoteAt || 0)
    if (remoteNewer && !options.force && remoteMeta && remoteMeta.deviceId !== sync.deviceId) {
      await updateSync(settings, { conflict: true, dirty: true })
      return { action: 'conflict', message: '云端有另一台设备的更新。请选择“上传本机”或“从云端恢复”。' }
    }
    if (remoteNewer && !options.force && remoteMeta && remoteMeta.deviceId === sync.deviceId) {
      // 本机上次上传的更新，无需再覆盖。
      return { action: 'none', message: '已是最新。' }
    }
    const text = await buildSnapshot(await getSettings())
    const { payload, compressed } = await encrypt(text, sync.bucket, sync.key)
    const updatedAt = Math.max(Date.now(), (remoteMeta?.updatedAt || 0) + 1)
    const meta: RemoteMeta = {
      v: 1,
      updatedAt,
      deviceId: sync.deviceId || crypto.randomUUID(),
      chunks: 0,
      compressed,
    }
    const storedAt = await putRemote(sync.bucket, sync.key, meta, payload)
    await updateSync(await getSettings(), {
      dirty: false,
      conflict: false,
      lastRemoteAt: storedAt,
      lastSyncAt: Date.now(),
    })
    return { action: 'pushed', message: '已上传到云端。' }
  } catch (err) {
    return { action: 'none', message: err instanceof Error ? err.message : '同步失败。' }
  } finally {
    pushing = false
  }
}

export async function pullLocal(options: { auto?: boolean; reload?: boolean } = {}): Promise<SyncResult> {
  if (pulling) return { action: 'none', message: '正在同步中。' }
  const settings = await getSettings()
  const sync = settings.sync
  if (!sync?.enabled || !sync.bucket || !sync.key) return { action: 'none', message: '没有开启同步。' }
  if (!cryptoReady()) return { action: 'none', message: '需要 HTTPS 或 localhost 才能解密同步数据。' }
  pulling = true
  try {
    const remote = await fetchRemote(settings).catch((err) => {
      if (err instanceof Error && /404|分块/.test(err.message)) return null
      throw err
    })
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
  if (!sync?.enabled) return { action: 'none', message: '没有开启同步。' }
  const remote = await fetchRemote(settings).catch(() => null)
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

export async function createSync(email: string): Promise<{ code: string; result: SyncResult }> {
  if (!cryptoReady()) throw new Error('同步需要 HTTPS 或 localhost。')
  suppressDirty = true
  try {
    const bucket = await createBucket(email)
    const secret = toBase64Url(randomBytes(32))
    const settings = await getSettings()
    const sync: SyncConfig = {
      enabled: true,
      bucket,
      key: secret,
      deviceId: crypto.randomUUID(),
      dirty: true,
    }
    await updateSettings({ sync })
    const result = await pushLocal({ force: true })
    return { code: makeSyncCode(bucket, secret), result }
  } finally {
    suppressDirty = false
    lastApplyAt = Date.now()
  }
}

export async function connectSync(code: string): Promise<SyncResult> {
  const parsed = parseSyncCode(code)
  if (!parsed) return { action: 'none', message: '同步码格式不对。' }
  if (!cryptoReady()) return { action: 'none', message: '同步需要 HTTPS 或 localhost。' }
  suppressDirty = true
  try {
    const settings = await getSettings()
    const next: SyncConfig = {
      enabled: true,
      bucket: parsed.bucket,
      key: parsed.secret,
      deviceId: crypto.randomUUID(),
      dirty: false,
    }
    await updateSettings({ sync: next })
    const updated = await getSettings()
    const remote = await fetchRemote(updated).catch((err) => {
      throw new Error(err instanceof Error ? err.message : '读取云端数据失败。')
    })
    if (!remote) {
      await updateSync(updated, { dirty: true })
      const result = await pushLocal({ force: true })
      return { ...result, message: result.action === 'pushed' ? '这个同步码还没有云端数据，已把本机数据上传。' : result.message }
    }
    await applyRemote(updated, remote.payload, remote.meta)
    return { action: 'pulled', message: '已连接，并用云端数据覆盖本机。', reload: true }
  } finally {
    suppressDirty = false
    lastApplyAt = Date.now()
  }
}

export async function disableSync(): Promise<void> {
  await updateSettings({ sync: undefined })
}

export async function bootSync(): Promise<void> {
  const settings = await getSettings()
  const sync = settings.sync
  if (!sync?.enabled || !sync.bucket || !sync.key) {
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
      } else if (!remoteNewer && sync.lastRemoteAt === undefined && !localHasData) {
        await updateSync(settings, { lastRemoteAt: remote.meta.updatedAt })
      } else if (sync.dirty || !remote) {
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
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    void (async () => {
      const settings = await getSettings()
      const sync = settings.sync
      if (!sync?.enabled || sync.dirty || sync.conflict || pushing || pulling) return
      try {
        const remote = await fetchRemote(settings)
        if (remote && remote.meta.updatedAt > (sync.lastRemoteAt || 0) && remote.meta.deviceId !== sync.deviceId) {
          await applyRemote(settings, remote.payload, remote.meta)
          window.location.reload()
        }
      } catch {
        // 静默失败，保留本地数据。
      }
    })()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onVisible)
  if (navigator.onLine) window.setTimeout(onVisible, 2500)
}

export function isSyncReady(): boolean {
  return cryptoReady()
}
