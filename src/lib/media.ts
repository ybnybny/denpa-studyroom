import type { ImageAttachment } from './types'
import { uid } from './db'

const MAX_EDGE = 2000
const MAX_INPUT_BYTES = 18 * 1024 * 1024

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('这张图片打不开，换一张试试。HEIC 格式可以先截图再发。'))
    img.src = src
  })
}

export async function compressImageFile(file: File): Promise<ImageAttachment> {
  if (!file.type.startsWith('image/')) throw new Error('这不是图片文件。')
  if (file.size > MAX_INPUT_BYTES) throw new Error('图片太大了（超过 18MB）。截图或压缩一下再发。')
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImage(objectUrl)
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    if (!w || !h) throw new Error('图片尺寸读不出来。')
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h))
    const outW = Math.max(1, Math.round(w * scale))
    const outH = Math.max(1, Math.round(h * scale))
    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器没法处理这张图片。')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, outW, outH)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, outW, outH)
    const keepPng = file.type === 'image/png'
    let dataUrl = canvas.toDataURL(keepPng ? 'image/png' : 'image/jpeg', 0.9)
    if (dataUrl.length > 3_800_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.82)
    }
    return {
      id: uid('img'),
      dataUrl,
      name: file.name || 'image',
      width: outW,
      height: outH,
      bytes: Math.round((dataUrl.length * 3) / 4),
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function compressDataUrl(dataUrl: string, name = 'image'): Promise<ImageAttachment> {
  const res = await fetch(dataUrl)
  const blob = await res.blob()
  const file = new File([blob], name, { type: blob.type || 'image/png' })
  return compressImageFile(file)
}

export function formatBytes(bytes?: number): string {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    } catch {
      return false
    }
  }
}

/** A small, dependency-free soft beep for focus completion. */
export function playChime(kind: 'done' | 'soft' = 'done'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const notes = kind === 'done' ? [523.25, 659.25, 783.99] : [440]
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const start = ctx.currentTime + i * 0.16
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + 0.8)
    })
    setTimeout(() => { void ctx.close() }, 2000)
  } catch {
    // Sound is optional.
  }
}
