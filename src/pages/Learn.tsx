import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  BookOpen,
  ExternalLink,
  FileText,
  Languages,
  LibraryBig,
  NotebookPen,
  RefreshCw,
  Search,
  Target,
  Workflow,
} from 'lucide-react'
import { db } from '../lib/db'
import { activePlan } from '../lib/context'
import { todayStr } from '../lib/dates'
import { CANONICAL_RESOURCES } from '../data/content'
import { PageHeader, Tag } from '../components/ui'

export function Learn() {
  const navigate = useNavigate()
  const today = todayStr()
  const data = useLiveQuery(async () => {
    const [plan, tasks, reviews, sets, notes, skills] = await Promise.all([
      activePlan(),
      db.tasks.toArray(),
      db.reviewItems.where('status').equals('active').toArray(),
      db.problemSets.orderBy('createdAt').reverse().toArray(),
      db.notes.orderBy('updatedAt').reverse().toArray(),
      db.skills.toArray(),
    ])
    const planTasks = plan ? tasks.filter((t) => t.planId === plan.id) : []
    const done = planTasks.filter((t) => t.status === 'done' || t.status === 'partial').length
    const dueReviews = reviews.filter((r) => r.dueAt <= Date.now()).length
    const learningSkills = skills.filter((s) => s.status === 'learning' || s.status === 'solid' || s.status === 'exploring').length
    return {
      plan,
      planDone: done,
      planTotal: planTasks.length,
      reviewsTotal: reviews.length,
      dueReviews,
      sets,
      notes,
      skills,
      learningSkills,
    }
  }, [today])

  const tiles = [
    {
      key: 'plan',
      to: '/plan',
      icon: Target,
      title: '学习规划',
      sub: data?.plan
        ? `《${data.plan.title}》 · ${data.planDone}/${data.planTotal} 件`
        : '还没有主线。用一句话排一条能走的路。',
      badge: data?.plan ? '进行中' : '待开始',
      primary: true,
    },
    {
      key: 'review',
      to: '/review',
      icon: RefreshCw,
      title: '复习',
      sub: data?.dueReviews ? `${data.dueReviews} 张卡到期，趁还记得去捡回来。` : `共 ${data?.reviewsTotal ?? 0} 张卡，暂时没有到期的。`,
      badge: data?.dueReviews ? `${data.dueReviews} 待复习` : '清空',
    },
    {
      key: 'exercises',
      to: '/exercises',
      icon: LibraryBig,
      title: '习题',
      sub: data?.sets?.length ? `最近：《${data.sets[0].title}》` : 'AI 自编，或从洛谷 / Codeforces 等 OJ 找真题。',
      badge: `${data?.sets?.length ?? 0} 套`,
    },
    {
      key: 'notes',
      to: '/notes',
      icon: NotebookPen,
      title: '答疑笔记',
      sub: data?.notes?.length ? `最近：《${data.notes[0].title}》` : '答疑后自动整理成读得懂的笔记。',
      badge: `${data?.notes?.length ?? 0} 篇`,
    },
    {
      key: 'skills',
      to: '/skills',
      icon: Workflow,
      title: '知识技能栈',
      sub: data?.learningSkills ? `${data.learningSkills} 个节点在长，另有一些想去的方向。` : '学一点之后，让电台根据记录扫描。',
      badge: '扫描',
    },
    {
      key: 'translate',
      to: '/translate',
      icon: Languages,
      title: '翻译',
      sub: '英文 / 日文资料、PDF、图片，翻成读得下去的中文。',
      badge: '文本 / 文档',
    },
    {
      key: 'resources',
      to: '/resources',
      icon: Search,
      title: '找资料',
      sub: '联网找教程、教材、题单。找到之后，顺手排进今天。',
      badge: '联网',
    },
  ]

  return (
    <div className="learn-page page-enter">
      <PageHeader
        eyebrow="STUDY DESK"
        title="学习"
        sub="规划、复习、习题、笔记、翻译都在这儿。你不需要每次都想清楚“下一步干什么”。"
      />
      <div className="learn-grid">
        {tiles.map((tile) => {
          const Icon = tile.icon
          return (
            <button key={tile.key} type="button" className={`learn-tile ${tile.primary ? 'is-primary' : ''}`} onClick={() => navigate(tile.to)}>
              <div className="learn-tile-top">
                <span className="learn-icon"><Icon size={22} strokeWidth={1.7} /></span>
                <Tag>{tile.badge}</Tag>
              </div>
              <div className="learn-tile-body">
                <h2>{tile.title}</h2>
                <p>{tile.sub}</p>
              </div>
              <ArrowRight size={17} className="learn-arrow" />
            </button>
          )
        })}
      </div>

      <section className="learn-links">
        <div className="section-head">
          <div>
            <div className="eyebrow mono">GO THERE YOURSELF</div>
            <h2 className="section-title">常去的地方</h2>
            <p className="section-sub">不必什么都等 AI 讲。有些东西去源头看更快。</p>
          </div>
        </div>
        <div className="canonical-grid">
          {CANONICAL_RESOURCES.slice(0, 8).map((r) => (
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
        <button type="button" className="text-link" onClick={() => navigate('/resources')}>还有更多，或者自己搜 →</button>
      </section>
    </div>
  )
}
