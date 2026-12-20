import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ExternalLink,
  Plus,
  Search,
  Sparkles,
  Target,
} from 'lucide-react'
import { useApp } from '../app/AppContext'
import { addNote, addTask } from '../lib/actions'
import { generateResources } from '../lib/notes'
import { todayStr } from '../lib/dates'
import { toast } from '../lib/bus'
import { CANONICAL_RESOURCES, OJ_LIST, STATES } from '../data/content'
import { Button, Card, EmptyState, PageHeader, Spinner, Tag } from '../components/ui'
import { RadioMascot } from '../components/Mascot'

const QUICK_QUERIES = [
  'C++ 指针和引用 入门',
  '二分答案 洛谷题单',
  '线性代数 直观 教程',
  'CS61A 中文 教材',
  '哲学阅读 入门 书单',
  'galgame 写作 教程',
  '英语语法 自学',
]

interface ResourceResult {
  title: string
  url: string
  type: string
  why: string
  use: string
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function Resources() {
  const navigate = useNavigate()
  const { settings, pushToast } = useApp()
  const [query, setQuery] = useState('')
  const [summary, setSummary] = useState('')
  const [resources, setResources] = useState<ResourceResult[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [error, setError] = useState('')
  const [added, setAdded] = useState<Set<string>>(new Set())

  const search = async (text?: string) => {
    const q = (text ?? query).trim()
    if (!q) {
      setError('先写一个想找的主题。')
      return
    }
    if (loading) return
    setQuery(q)
    setLoading(true)
    setError('')
    setSummary('')
    setResources([])
    setAdded(new Set())
    try {
      const result = await generateResources({ query: q, settings })
      setSummary(result.summary)
      setResources(result.resources)
      setSearched(true)
      if (result.resources.length === 0) toast('这次没挑出合适的，换个说法试试。', 'info')
    } catch (err) {
      setError(err instanceof Error ? err.message : '这次没搜成，再试一次。')
    } finally {
      setLoading(false)
    }
  }

  const addToToday = async (resource: ResourceResult) => {
    try {
      const isOj = resource.type === 'OJ' || /OJ|题单|刷题/.test(resource.type + resource.title)
      await addTask({
        title: `${isOj ? '去看题单' : '看资料'}：${resource.title}`.slice(0, 100),
        detail: resource.use || resource.why,
        acceptance: isOj ? '打开链接，挑 2 道题记进今天的任务；做不做另说。' : '看完指定的部分，写下 3 条收获或 1 个问题。',
        date: todayStr(),
        minutes: 30,
        kind: 'read',
        source: 'manual',
      })
      setAdded((prev) => new Set(prev).add(resource.url))
      toast('排进今天的任务了。', 'success')
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '没排进去。', kind: 'error' })
    }
  }

  return (
    <div className="resources-page page-enter">
      <PageHeader
        eyebrow="RESOURCE HUNT"
        title="找资料"
        sub="不用一上来就让 AI 讲。先找到源头，看哪一段、做什么，比听一大段解释有用。"
        action={<Button variant="outline" icon={<Target size={15} />} onClick={() => navigate('/exercises?new=1&source=oj')}>去 OJ 找题</Button>}
      />

      <Card className="resource-search-card">
        <form
          className="resource-search"
          onSubmit={(e) => {
            e.preventDefault()
            void search()
          }}
        >
          <Search size={19} />
          <input
            className="resource-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="想找什么？例：C++ STL 入门、二分答案题单、线性代数教材、哲学阅读书单……"
            maxLength={120}
            aria-label="搜资料"
          />
          <Button type="submit" loading={loading} icon={<Sparkles size={15} />}>搜一下</Button>
        </form>
        <div className="chip-row resource-quick">
          {QUICK_QUERIES.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => void search(q)}>{q}</button>
          ))}
        </div>
        <p className="muted small">会联网搜一轮，再挑出真正值得看的。找不到就如实说，不硬凑。</p>
      </Card>

      {loading && (
        <Card className="resource-loading">
          <div className="resource-loading-art"><RadioMascot size={130} /></div>
          <Spinner label="小灯在翻网上的资料……" />
          <p className="muted small">搜索 + 筛选大概要 20-40 秒。可以先去倒杯水。</p>
        </Card>
      )}

      {error && <div className="error-box"><strong>这次没搜成。</strong><p>{error}</p></div>}

      {searched && !loading && (
        <section className="resource-results">
          <div className="resource-result-head">
            <div>
              <div className="eyebrow mono">CURATED · {resources.length} 条</div>
              <h2>“{query}”</h2>
              {summary && <p className="resource-summary">{summary}</p>}
            </div>
          </div>
          {resources.length === 0 ? (
            <Card className="empty-card">
              <EmptyState
                title="这次没挑出合适的"
                text={STATES.resources.empty.text}
                action={<Button variant="outline" onClick={() => { setQuery(''); setSearched(false); setError('') }}>换个词再搜</Button>}
              />
            </Card>
          ) : (
            <div className="resource-result-list">
              {resources.map((r) => (
                <article key={r.url} className="resource-result">
                  <div className="resource-result-top">
                    <Tag>{r.type}</Tag>
                    <span className="mono muted">{hostOf(r.url)}</span>
                  </div>
                  <a href={r.url} target="_blank" rel="noreferrer noopener" className="resource-result-title">
                    {r.title} <ExternalLink size={14} />
                  </a>
                  <p className="resource-why">{r.why}</p>
                  <p className="resource-use"><span className="mono">怎么用</span> {r.use}</p>
                  <div className="resource-result-actions">
                    <Button
                      variant={added.has(r.url) ? 'ghost' : 'outline'}
                      size="sm"
                      icon={added.has(r.url) ? <Sparkles size={14} /> : <Plus size={14} />}
                      onClick={() => void addToToday(r)}
                      disabled={added.has(r.url)}
                    >
                      {added.has(r.url) ? '已排进今天' : '排进今天'}
                    </Button>
                    <a href={r.url} target="_blank" rel="noreferrer noopener" className="text-link">现在去看 <ArrowRight size={13} /></a>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {!searched && !loading && (
        <Card className="empty-card">
          <EmptyState
            illustration={<RadioMascot size={130} />}
            title={STATES.resources.empty.title}
            text="输入一个主题，我会联网找教程、教材、题单和稳定入口。也可以点上面的快捷词。"
          />
        </Card>
      )}

      <section className="resource-canonical">
        <div className="section-head">
          <div>
            <div className="eyebrow mono">GOOD PLACES</div>
            <h2 className="section-title">常去的地方</h2>
            <p className="section-sub">这些入口长期稳定。写代码查 cppreference，学算法看 OI Wiki，刷题去 OJ。</p>
          </div>
        </div>
        <div className="canonical-grid">
          {CANONICAL_RESOURCES.map((r) => (
            <a key={r.url} href={r.url} target="_blank" rel="noreferrer noopener" className="canonical-link">
              <div className="canonical-top">
                <span className="tag">{r.type}</span>
                <ExternalLink size={13} />
              </div>
              <strong>{r.title}</strong>
              <p>{r.note}</p>
            </a>
          ))}
        </div>
        <div className="oj-links" style={{ marginTop: 18 }}>
          {OJ_LIST.map((oj) => (
            <a key={oj.id} href={oj.home} target="_blank" rel="noreferrer noopener" className="oj-link">{oj.name} <ExternalLink size={12} /></a>
          ))}
        </div>
      </section>
    </div>
  )
}
