import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  Languages,
  LibraryBig,
  NotebookPen,
  RefreshCw,
  Target,
  Workflow,
} from 'lucide-react'
import { db } from '../lib/db'
import { activePlan } from '../lib/context'
import { todayStr } from '../lib/dates'
import { PageHeader } from '../components/ui'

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
    return { plan, planDone: done, planTotal: planTasks.length, reviewsTotal: reviews.length, dueReviews, sets, notes, skills }
  }, [today])

  const tiles = [
    {
      key: 'plan', to: '/plan', icon: Target, title: '学习规划',
      meta: data?.plan ? `${data.plan.daysPlan.length} 天 · ${data.planDone}/${data.planTotal} 项` : '未开始',
    },
    {
      key: 'review', to: '/review', icon: RefreshCw, title: '复习',
      meta: data?.dueReviews ? `${data.dueReviews} 张待复习` : `共 ${data?.reviewsTotal ?? 0} 张`,
    },
    {
      key: 'exercises', to: '/exercises', icon: LibraryBig, title: '习题',
      meta: `${data?.sets?.length ?? 0} 套`,
    },
    {
      key: 'notes', to: '/notes', icon: NotebookPen, title: '笔记',
      meta: `${data?.notes?.length ?? 0} 篇`,
    },
    {
      key: 'skills', to: '/skills', icon: Workflow, title: '技能栈',
      meta: `${data?.skills?.length ?? 0} 个节点`,
    },
    {
      key: 'translate', to: '/translate', icon: Languages, title: '翻译',
      meta: '文本 / 文档 / 图片',
    },
  ]

  return (
    <div className="learn-page page-enter">
      <PageHeader title="学习" />
      <div className="learn-grid">
        {tiles.map((tile) => {
          const Icon = tile.icon
          return (
            <button key={tile.key} type="button" className="learn-tile" onClick={() => navigate(tile.to)}>
              <span className="learn-icon"><Icon size={21} strokeWidth={1.7} /></span>
              <span className="learn-tile-body">
                <h2>{tile.title}</h2>
                <p>{tile.meta}</p>
              </span>
              <ArrowRight size={16} className="learn-arrow" />
            </button>
          )
        })}
      </div>
    </div>
  )
}
