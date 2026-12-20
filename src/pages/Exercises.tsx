import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleDashed,
  ExternalLink,
  HelpCircle,
  LibraryBig,
  Search,
  Sparkles,
  Target,
} from 'lucide-react'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import { generateExerciseSet, type ExerciseDifficulty, type ExerciseSource } from '../lib/exercises'
import { formatTimestamp, todayStr } from '../lib/dates'
import { OJ_LIST, STATES } from '../data/content'
import { toast } from '../lib/bus'
import { Button, Card, EmptyState, Modal, PageHeader, ProgressBar, Segmented, Spinner, Tag } from '../components/ui'
import { RadioMascot } from '../components/Mascot'
import type { OjId, ProblemSet } from '../lib/types'

const COUNTS_AI = [3, 5, 8, 10]
const COUNTS_OJ = [3, 5, 8]
const DIFFICULTIES: { value: ExerciseDifficulty; label: string }[] = [
  { value: 'easy', label: '入门' },
  { value: 'medium', label: '进阶' },
  { value: 'hard', label: '挑战' },
]

function setStats(set: ProblemSet) {
  const done = set.problems.filter((p) => p.status === 'done').length
  const stuck = set.problems.filter((p) => p.status === 'stuck').length
  const todo = set.problems.length - done - stuck
  return { done, stuck, todo, total: set.problems.length, percent: set.problems.length ? Math.round((done / set.problems.length) * 100) : 0 }
}

export function Exercises() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { settings, pushToast } = useApp()
  const sets = useLiveQuery(() => db.problemSets.orderBy('createdAt').reverse().toArray(), [])
  const [modalOpen, setModalOpen] = useState(false)
  const [topic, setTopic] = useState('')
  const [source, setSource] = useState<ExerciseSource>('ai')
  const [count, setCount] = useState(5)
  const [difficulty, setDifficulty] = useState<ExerciseDifficulty>('medium')
  const [ojSites, setOjSites] = useState<OjId[]>(settings.preferredOjs?.length ? settings.preferredOjs : ['luogu', 'codeforces'])
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const handledQuery = useMemo(() => new URLSearchParams(searchParams), [searchParams])

  useEffect(() => {
    if (handledQuery.get('new') === '1') {
      const t = handledQuery.get('topic') || ''
      const s = handledQuery.get('source')
      setTopic(t)
      if (s === 'oj' || s === 'ai') setSource(s)
      setModalOpen(true)
      const next = new URLSearchParams(handledQuery)
      next.delete('new')
      next.delete('topic')
      next.delete('source')
      setSearchParams(next, { replace: true })
    }
  }, [handledQuery, setSearchParams])

  const openCreator = () => {
    setTopic('')
    setSource('ai')
    setCount(5)
    setDifficulty('medium')
    setOjSites(settings.preferredOjs?.length ? settings.preferredOjs : ['luogu', 'codeforces'])
    setError('')
    setModalOpen(true)
  }

  const toggleOj = (id: OjId) => {
    setOjSites((list) => list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  }

  const generate = async () => {
    if (generating) return
    if (source === 'oj' && ojSites.length === 0) {
      setError('至少选一个 OJ。')
      return
    }
    setGenerating(true)
    setError('')
    try {
      const result = await generateExerciseSet({
        topic: topic.trim() || undefined,
        count,
        difficulty,
        source,
        ojSites: source === 'oj' ? ojSites : undefined,
        addTask: true,
        settings,
      })
      toast(`出了 ${result.set.problems.length} 道题。${result.notes || ''}`, 'success')
      setModalOpen(false)
      navigate(`/exercises/${result.set.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '这次没出成题，再试一次。')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="exercises-page page-enter">
      <PageHeader
        eyebrow="PRACTICE"
        title="习题"
        sub="AI 自编，或者从你指定的 OJ 找真题。题目会顺手排进今天的任务。"
        action={<Button icon={<Sparkles size={15} />} onClick={openCreator}>出题</Button>}
      />

      {sets === undefined ? (
        <div className="page-loading"><Spinner label="正在翻习题集……" /></div>
      ) : sets.length === 0 ? (
        <Card className="empty-card">
          <EmptyState
            illustration={<RadioMascot size={140} />}
            title={STATES.exercises.empty.title}
            text={STATES.exercises.empty.text}
            action={(
              <div className="empty-actions">
                <Button icon={<Sparkles size={15} />} onClick={openCreator}>AI 出几道</Button>
                <Button variant="outline" icon={<Search size={15} />} onClick={() => { setSource('oj'); setModalOpen(true) }}>从 OJ 找题</Button>
              </div>
            )}
          />
        </Card>
      ) : (
        <div className="set-list">
          {sets.map((set) => {
            const stats = setStats(set)
            return (
              <article key={set.id} className="set-card">
                <button type="button" className="set-main" onClick={() => navigate(`/exercises/${set.id}`)}>
                  <div className="set-top">
                    <div className="set-tags">
                      <Tag>{set.source === 'oj' ? 'OJ 真题' : 'AI 自编'}</Tag>
                      <Tag>{set.difficulty}</Tag>
                      <Tag>{set.problems.length} 道</Tag>
                    </div>
                    <span className="mono muted">{formatTimestamp(set.createdAt)}</span>
                  </div>
                  <h2>{set.title}</h2>
                  <p className="set-topic">{set.topic}</p>
                  <div className="set-progress">
                    <ProgressBar value={stats.percent} />
                    <div className="set-progress-meta mono">
                      <span><CheckCircle2 size={12} /> {stats.done}</span>
                      <span><CircleDashed size={12} /> {stats.stuck}</span>
                      <span><Circle size={12} /> {stats.todo}</span>
                    </div>
                  </div>
                </button>
                <ChevronRight size={18} className="set-arrow" />
              </article>
            )
          })}
        </div>
      )}

      <Card className="oj-home-card">
        <div className="eyebrow mono">YOUR OJs</div>
        <h3>常去的 OJ</h3>
        <div className="oj-links">
          {OJ_LIST.map((oj) => (
            <a key={oj.id} href={oj.home} target="_blank" rel="noreferrer noopener" className="oj-link">
              {oj.name} <ExternalLink size={12} />
            </a>
          ))}
        </div>
        <p className="muted small">在“我的 → 常用 OJ”里可以改默认从哪些 OJ 找题。</p>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => { if (!generating) setModalOpen(false) }}
        eyebrow="出一套题"
        title={source === 'oj' ? '从 OJ 找几道真题' : '让小灯出几道题'}
        footer={(
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={generating}>先不出了</Button>
            <Button onClick={generate} loading={generating} icon={source === 'oj' ? <Search size={15} /> : <Sparkles size={15} />}>
              {source === 'oj' ? '去 OJ 找题' : '开始出题'}
            </Button>
          </>
        )}
      >
        <div className="form-stack">
          <div className="field">
            <span className="field-label">题目来源</span>
            <Segmented<ExerciseSource>
              value={source}
              onChange={setSource}
              options={[
                { value: 'ai', label: 'AI 自编' },
                { value: 'oj', label: '从 OJ 找真题' },
              ]}
              ariaLabel="题目来源"
            />
          </div>
          <label className="field">
            <span className="field-label">主题</span>
            <input
              className="input"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="例：二分答案的边界、递归、线性方程组、动词时态……"
              maxLength={80}
            />
            <span className="field-hint">留空会优先按你最近的薄弱点和当前规划来出。</span>
          </label>
          <div className="form-row">
            <div className="field">
              <span className="field-label">数量</span>
              <div className="chip-row">
                {(source === 'oj' ? COUNTS_OJ : COUNTS_AI).map((n) => (
                  <button key={n} type="button" className={`chip ${count === n ? 'is-active' : ''}`} onClick={() => setCount(n)}>{n} 道</button>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="field-label">难度</span>
              <div className="chip-row">
                {DIFFICULTIES.map((d) => (
                  <button key={d.value} type="button" className={`chip ${difficulty === d.value ? 'is-active' : ''}`} onClick={() => setDifficulty(d.value)}>{d.label}</button>
                ))}
              </div>
            </div>
          </div>
          {source === 'oj' && (
            <div className="field">
              <span className="field-label">从哪些 OJ 找</span>
              <div className="chip-row">
                {OJ_LIST.map((oj) => (
                  <button key={oj.id} type="button" className={`chip ${ojSites.includes(oj.id) ? 'is-active' : ''}`} onClick={() => toggleOj(oj.id)}>{oj.name}</button>
                ))}
              </div>
              <span className="field-hint">会先联网找真实题目，只保留能确认的链接。洛谷题号会优先找题目页；Codeforces 直接用题库。找不到会少给，不会编。</span>
            </div>
          )}
          {generating && (
            <div className="inline-loading">
              <Spinner label={source === 'oj' ? '正在联网找题……可能要半分钟。' : '小灯在出题、写答案和解析……'} />
            </div>
          )}
          {error && <div className="error-box"><strong>这次没出成。</strong><p>{error}</p></div>}
          <p className="muted small">生成后会直接加进今天的任务，做完还能自动打勾。</p>
        </div>
      </Modal>
    </div>
  )
}
