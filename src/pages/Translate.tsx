import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Check,
  Copy,
  FileText,
  Languages,
  LoaderCircle,
  NotebookPen,
  Square,
  Upload,
  X,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { addNote } from '../lib/actions'
import { copyToClipboard, formatBytes } from '../lib/media'
import {
  LANG_OPTIONS,
  MODE_OPTIONS,
  buildTranslationNote,
  extractDocument,
  langInfo,
  splitIntoChunks,
  translateImage,
  translateText,
  type TranslateLang,
  type TranslateMode,
  type TranslateSegment,
} from '../lib/translate'
import { toast } from '../lib/bus'
import { STATES } from '../data/content'
import { Markdown } from '../components/Markdown'
import { MushroomMascot } from '../components/Mascot'
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  ProgressBar,
  Segmented,
  Spinner,
  Tag,
} from '../components/ui'

type Tab = 'text' | 'doc'

export function Translate() {
  const navigate = useNavigate()
  const { settings, pushToast } = useApp()
  const [tab, setTab] = useState<Tab>('text')
  const [lang, setLang] = useState<TranslateLang>('auto_zh')
  const [mode, setMode] = useState<TranslateMode>('natural')
  const [sourceText, setSourceText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [segments, setSegments] = useState<TranslateSegment[]>([])
  const [running, setRunning] = useState(false)
  const [stage, setStage] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [resultKind, setResultKind] = useState<'text' | 'image'>('text')
  const [resultFile, setResultFile] = useState<string | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null)
  const [savingNote, setSavingNote] = useState(false)
  const [copied, setCopied] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const hasOutput = segments.length > 0 || running

  useEffect(() => {
    setSavedNoteId(null)
    setError('')
  }, [segments, sourceText, file, lang, mode])

  const resetResult = () => {
    setSegments([])
    setResultFile(null)
    setImagePreview(null)
    setProgress(null)
    setStage('')
    setError('')
    setSavedNoteId(null)
  }

  const stop = () => {
    abortRef.current?.abort()
  }

  const translate = async () => {
    if (running) return
    setError('')
    setSavedNoteId(null)
    setImagePreview(null)
    setProgress(null)
    setStage('')
    const controller = new AbortController()
    abortRef.current = controller
    setRunning(true)
    try {
      if (tab === 'text') {
        const text = sourceText.trim()
        if (!text) {
          setError('先把要翻译的文字贴进来。')
          setRunning(false)
          abortRef.current = null
          return
        }
        const chunks = splitIntoChunks(text)
        setResultKind('text')
        setResultFile(null)
        setSegments(chunks.map((c) => ({ source: c, translation: '' })))
        setProgress({ done: 0, total: chunks.length })
        setStage(chunks.length > 1 ? `正在翻译第 1 / ${chunks.length} 段……` : '正在翻译……')
        const result = await translateText({
          text,
          lang,
          mode,
          settings,
          signal: controller.signal,
          onProgress: (done, total) => {
            setProgress({ done, total })
            if (done < total) setStage(total > 1 ? `正在翻译第 ${done + 1} / ${total} 段……` : '正在翻译……')
          },
          onPartial: (index, partial, total) => {
            setSegments((prev) => {
              const next = prev.length ? [...prev] : Array.from({ length: total }, () => ({ source: '', translation: '' }))
              if (!next[index]) next[index] = { source: chunks[index] || '', translation: '' }
              next[index] = { ...next[index], translation: partial }
              return next
            })
          },
        })
        setSegments(result)
        setStage('')
        setProgress({ done: result.length, total: result.length })
        toast('翻好了。', 'success')
      } else {
        if (!file) {
          setError('先选一份文档或图片。')
          setRunning(false)
          abortRef.current = null
          return
        }
        setStage('正在读取文件……')
        const extracted = await extractDocument(file, (msg) => setStage(msg))
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
        if (extracted.kind === 'image' && extracted.image) {
          setResultKind('image')
          setResultFile(file.name)
          setImagePreview(extracted.image.dataUrl)
          setSegments([{ source: '（图片原文）', translation: '' }])
          setStage('正在识别图片并翻译……')
          let latest = ''
          const seg = await translateImage({
            image: extracted.image,
            lang,
            mode,
            settings,
            signal: controller.signal,
            fileName: file.name,
            onText: (partial) => {
              latest = partial
              setSegments([{ source: '（图片原文）', translation: partial }])
            },
          })
          setSegments([seg])
          setStage('')
          setProgress({ done: 1, total: 1 })
          toast('翻好了。', 'success')
        } else {
          const chunks = splitIntoChunks(extracted.text)
          if (chunks.length === 0) throw new Error('文件里没有可翻译的文字。')
          setResultKind('text')
          setResultFile(file.name)
          setSegments(chunks.map((c) => ({ source: c, translation: '' })))
          setProgress({ done: 0, total: chunks.length })
          setStage(chunks.length > 1 ? `正在翻译第 1 / ${chunks.length} 段……` : '正在翻译……')
          const result = await translateText({
            text: extracted.text,
            lang,
            mode,
            settings,
            signal: controller.signal,
            fileName: file.name,
            onProgress: (done, total) => {
              setProgress({ done, total })
              if (done < total) setStage(total > 1 ? `正在翻译第 ${done + 1} / ${total} 段……` : '正在翻译……')
            },
            onPartial: (index, partial, total) => {
              setSegments((prev) => {
                const next = prev.length ? [...prev] : Array.from({ length: total }, () => ({ source: '', translation: '' }))
                if (!next[index]) next[index] = { source: chunks[index] || '', translation: '' }
                next[index] = { ...next[index], translation: partial }
                return next
              })
            },
          })
          setSegments(result)
          setStage('')
          setProgress({ done: result.length, total: result.length })
          toast('翻好了。', 'success')
        }
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        toast('停止了。已经翻出来的部分还留着。', 'info')
      } else {
        setError(err instanceof Error ? err.message : '这次没翻成，再试一次。')
      }
    } finally {
      abortRef.current = null
      setRunning(false)
      setStage('')
    }
  }

  const completeSegments = segments.filter((s) => s.translation.trim())
  const translationText = completeSegments.map((s) => s.translation).join('\n\n')
  const sourceAvailable = tab === 'text' ? sourceText.trim().length > 0 : !!file
  const bilingual = mode === 'bilingual'

  const copyResult = async () => {
    if (!translationText) return
    const text = bilingual
      ? completeSegments.map((s) => `【原文】\n${s.source}\n\n【译文】\n${s.translation}`).join('\n\n')
      : translationText
    const ok = await copyToClipboard(text)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
      toast('复制了。', 'success')
    } else {
      pushToast({ text: '没复制上。', kind: 'warn' })
    }
  }

  const saveNote = async () => {
    if (savingNote || completeSegments.length === 0) return
    setSavingNote(true)
    try {
      const segs = completeSegments.map((s) => (s.source === '（图片原文）' ? { ...s, source: '' } : s))
      const built = buildTranslationNote({
        segments: segs,
        mode,
        lang,
        fileName: resultFile || (tab === 'doc' ? file?.name : undefined),
      })
      const note = await addNote({
        title: built.title,
        content: built.content,
        subject: '翻译',
        tags: ['翻译', langInfo(lang).short],
        auto: false,
      })
      setSavedNoteId(note.id)
      pushToast({
        text: '存进笔记了。',
        kind: 'success',
        actionLabel: '查看',
        onAction: () => navigate(`/notes/${note.id}`),
      })
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '没存进笔记。', kind: 'error' })
    } finally {
      setSavingNote(false)
    }
  }

  const onPickFile = (picked: File | null | undefined) => {
    if (!picked) return
    setFile(picked)
    resetResult()
  }

  const currentModeHint = MODE_OPTIONS.find((m) => m.value === mode)?.hint

  return (
    <div className="translate-page page-enter">
      <PageHeader
        eyebrow="TRANSLATE"
        title="翻译"
        sub="读英文、日文资料时用。课文、论文、题面都能翻；尽量说人话，不写成翻译腔。"
      />

      <div className="translate-layout">
        <div className="translate-input-col">
          <Card className="translate-config">
            <div className="field">
              <span className="field-label">语言</span>
              <select className="select" value={lang} onChange={(e) => setLang(e.target.value as TranslateLang)} aria-label="翻译语言">
                {LANG_OPTIONS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </div>
            <div className="field">
              <span className="field-label">怎么翻</span>
              <div className="chip-row">
                {MODE_OPTIONS.map((m) => (
                  <button key={m.value} type="button" className={`chip ${mode === m.value ? 'is-active' : ''}`} onClick={() => setMode(m.value)}>{m.label}</button>
                ))}
              </div>
              <span className="field-hint">{currentModeHint}</span>
            </div>
          </Card>

          <Card className="translate-input-card">
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: 'text', label: '文本' },
                { value: 'doc', label: '文档 / 图片' },
              ]}
              ariaLabel="翻译输入类型"
            />
            {tab === 'text' ? (
              <>
                <textarea
                  className="textarea translate-textarea"
                  rows={10}
                  value={sourceText}
                  onChange={(e) => { setSourceText(e.target.value); resetResult() }}
                  placeholder="把英文 / 日文 / 中文段落贴进来。公式可以保留 LaTeX，代码保留原样。"
                  maxLength={70000}
                />
                <div className="translate-input-foot">
                  <span className="mono muted">{sourceText.length.toLocaleString()} 字</span>
                  {sourceText && <button type="button" className="text-link" onClick={() => { setSourceText(''); resetResult() }}>清空</button>}
                </div>
              </>
            ) : (
              <div
                className={clsx('doc-drop', file && 'has-file')}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  const picked = e.dataTransfer.files?.[0]
                  onPickFile(picked)
                }}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md,.markdown,image/*"
                  className="visually-hidden"
                  onChange={(e) => { onPickFile(e.target.files?.[0]); e.target.value = '' }}
                />
                {file ? (
                  <div className="doc-file">
                    <div className="doc-file-icon"><FileText size={24} /></div>
                    <div className="doc-file-main">
                      <strong>{file.name}</strong>
                      <span className="mono muted">{formatBytes(file.size)} · {file.type || '文件'}</span>
                    </div>
                    <button type="button" className="icon-btn" aria-label="移除文件" onClick={() => { setFile(null); resetResult() }}><X size={17} /></button>
                  </div>
                ) : (
                  <button type="button" className="doc-drop-btn" onClick={() => fileRef.current?.click()}>
                    <Upload size={24} />
                    <strong>选一份文档，或者把文件拖进来</strong>
                    <span>PDF / DOCX / TXT / MD / 图片。单份不超过 30MB。</span>
                    <em>扫描版 PDF 取不到字，截图后按图片翻。旧版 .doc 请先另存为 .docx 或 PDF。</em>
                  </button>
                )}
              </div>
            )}
            {error && <div className="error-box"><strong>这次没翻成。</strong><p>{error}</p></div>}
            <div className="translate-actions">
              {running ? (
                <Button variant="outline" icon={<Square size={14} />} onClick={stop}>停止</Button>
              ) : (
                <Button size="lg" icon={<Languages size={16} />} onClick={translate} disabled={!sourceAvailable}>开始翻译</Button>
              )}
              <span className="muted small">{running ? '正在翻，别关页面。' : '翻译会消耗一点 DeepSeek 额度。'}</span>
            </div>
          </Card>
        </div>

        <div className="translate-output-col">
          {!hasOutput ? (
            <Card className="translate-empty">
              <EmptyState
                illustration={<MushroomMascot size={125} />}
                title={STATES.translation.empty.title}
                text={STATES.translation.empty.text}
                action={undefined}
              />
              <div className="translate-tips">
                <p><strong>翻教材：</strong>选“自然译文”，术语第一次出现会带英文。</p>
                <p><strong>啃难句：</strong>选“通俗讲解”，会多给一句解释。</p>
                <p><strong>想对着看：</strong>选“双语对照”，原文一段、译文一段。</p>
              </div>
            </Card>
          ) : (
            <Card className="translate-output">
              <div className="translate-output-head">
                <div>
                  <div className="eyebrow mono">TRANSLATION · {langInfo(lang).short} · {MODE_OPTIONS.find((m) => m.value === mode)?.label}</div>
                  <h2>{resultFile || '译文'}</h2>
                  {running && <div className="translate-stage"><Spinner label={stage || '正在翻译……'} /></div>}
                </div>
                <div className="translate-output-actions">
                  <Button variant="outline" size="sm" icon={copied ? <Check size={14} /> : <Copy size={14} />} onClick={copyResult} disabled={completeSegments.length === 0}>复制</Button>
                  <Button variant="outline" size="sm" icon={<NotebookPen size={14} />} onClick={saveNote} loading={savingNote} disabled={completeSegments.length === 0}>
                    {savedNoteId ? '存好了' : '存进笔记'}
                  </Button>
                </div>
              </div>
              {running && progress && progress.total > 1 && (
                <div className="translate-progress">
                  <ProgressBar value={progress.total ? (progress.done / progress.total) * 100 : 0} />
                  <span className="mono">{progress.done} / {progress.total} 段</span>
                </div>
              )}
              {resultKind === 'image' && imagePreview && (
                <div className="translate-image">
                  <img src={imagePreview} alt="待翻译图片" />
                  <span className="mono muted">图片原文</span>
                </div>
              )}
              <div className="translate-body">
                {segments.map((seg, i) => {
                  const done = seg.translation.trim().length > 0
                  return (
                    <div key={i} className={clsx('translate-seg', bilingual && 'is-bilingual')}>
                      {bilingual && resultKind !== 'image' && (
                        <div className="bilingual-source">
                          <div className="eyebrow mono">原文 · {i + 1}</div>
                          <Markdown content={seg.source} compact />
                        </div>
                      )}
                      <div className="bilingual-translation">
                        {bilingual && <div className="eyebrow mono">译文 · {i + 1}</div>}
                        {done ? (
                          <Markdown content={seg.translation} />
                        ) : running ? (
                          <div className="translate-waiting"><Spinner label={resultKind === 'image' ? '正在识别图片……' : '正在翻这一段……'} /></div>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
              {savedNoteId && (
                <div className="translate-saved">
                  <Check size={14} /> 已经存进笔记。 <button type="button" className="text-link" onClick={() => navigate(`/notes/${savedNoteId}`)}>去翻笔记</button>
                </div>
              )}
              {!running && completeSegments.length > 0 && (
                <p className="translate-disclaimer muted small">译文由 AI 生成。公式、代码和引用请对照原文检查；关键结论别只信译文。</p>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
