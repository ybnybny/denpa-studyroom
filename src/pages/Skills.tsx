import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowRight,
  BookOpen,
  Compass,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import clsx from 'clsx'
import { useApp } from '../app/AppContext'
import { db, uid } from '../lib/db'
import { generateSkillsScan } from '../lib/notes'
import { toast } from '../lib/bus'
import { STATES } from '../data/content'
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, Tag } from '../components/ui'
import { RadioMascot } from '../components/Mascot'
import type { SkillNode, SkillStatus } from '../lib/types'

const LEVEL_LABEL: Record<number, string> = {
  0: '还没开始',
  1: '刚接触',
  2: '能照做',
  3: '能独立做',
  4: '能讲清',
  5: '能迁移',
}

const STATUS_LABEL: Record<SkillStatus, string> = {
  want: '想去的方向',
  exploring: '正在探索',
  learning: '正在学',
  solid: '已经站稳',
}

function LevelBar({ level }: { level: number }) {
  return (
    <span className="level-bar" aria-label={`掌握度 ${level}/5：${LEVEL_LABEL[level]}`} title={`${LEVEL_LABEL[level]}（${level}/5）`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= level ? 'is-on' : ''} />)}
    </span>
  )
}

export function Skills() {
  const navigate = useNavigate()
  const { settings, pushToast } = useApp()
  const nodes = useLiveQuery(() => db.skills.toArray(), [])
  const [scanning, setScanning] = useState(false)
  const [newDirection, setNewDirection] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<SkillNode | null>(null)
  const [deleting, setDeleting] = useState(false)

  const groups = useMemo(() => {
    const rows = nodes || []
    const stack = rows.filter((s) => s.status === 'solid' || s.status === 'learning').sort((a, b) => b.level - a.level || a.title.localeCompare(b.title))
    const exploring = rows.filter((s) => s.status === 'exploring')
    const want = rows.filter((s) => s.status === 'want')
    return { stack, exploring, want }
  }, [nodes])

  const scan = async () => {
    if (scanning) return
    setScanning(true)
    try {
      const result = await generateSkillsScan({ settings })
      toast(`扫描完了：新增 ${result.added} 个技能节点，更新 ${result.updated} 个，新增 ${result.directions} 个探索方向。`, 'success')
    } catch (err) {
      pushToast({ text: err instanceof Error ? err.message : '这次没扫描成，再试一次。', kind: 'error', duration: 5000 })
    } finally {
      setScanning(false)
    }
  }

  const addDirection = async () => {
    const title = newDirection.trim()
    if (!title) return
    if ((nodes || []).some((n) => n.title.toLowerCase() === title.toLowerCase())) {
      pushToast({ text: '这个方向已经在了。', kind: 'info' })
      return
    }
    const now = Date.now()
    await db.skills.put({
      id: uid('skill'),
      title,
      subject: '探索',
      level: 0,
      status: 'want',
      evidence: [],
      note: '手动添加的方向。',
      source: 'manual',
      createdAt: now,
      updatedAt: now,
    })
    setNewDirection('')
    toast('放在“想去的方向”里了。', 'success')
    window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'skills' } }))
  }

  const setStatus = async (node: SkillNode, status: SkillStatus) => {
    await db.skills.put({ ...node, status, updatedAt: Date.now() })
    toast(status === 'exploring' ? '开始探索了。' : '放进技能栈了。', 'success')
    window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'skills' } }))
  }

  const remove = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await db.skills.delete(deleteTarget.id)
      toast('已删除。', 'success')
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const total = (nodes || []).length

  return (
    <div className="skills-page page-enter">
      <PageHeader
        title="技能栈"
        action={<Button icon={<RefreshCw size={15} />} onClick={scan} loading={scanning}>重新扫描</Button>}
      />

      {total > 0 && (
        <Card className="skills-summary">
          <div>
            <h2>{`${groups.stack.length} 项技能，${groups.exploring.length} 项探索中，${groups.want.length} 个想学的方向`}</h2>
          </div>
        </Card>
      )}

      {nodes !== undefined && total === 0 && (
        <Card className="empty-card">
          <EmptyState
            title={STATES.skills.empty.title}
            text={STATES.skills.empty.text}
            action={(
              <div className="empty-actions">
                <Button onClick={scan} loading={scanning} icon={<RefreshCw size={15} />}>扫描一次</Button>
                <Button variant="outline" onClick={() => navigate('/plan')}>去排个规划</Button>
              </div>
            )}
          />
        </Card>
      )}

      {groups.stack.length > 0 && (
        <section className="skills-section">
          <div className="section-head">
            <div>
              <h2 className="section-title">技能</h2>
            </div>
          </div>
          <div className="skill-grid">
            {groups.stack.map((node) => (
              <article key={node.id} className={clsx('skill-card', `status-${node.status}`)}>
                <div className="skill-card-head">
                  <div>
                    <div className="skill-tags">
                      <Tag>{node.subject}</Tag>
                      <Tag>{STATUS_LABEL[node.status]}</Tag>
                    </div>
                    <h3>{node.title}</h3>
                  </div>
                  <div className="skill-level">
                    <span className="mono">Lv.{node.level}</span>
                    <LevelBar level={node.level} />
                    <em>{LEVEL_LABEL[node.level]}</em>
                  </div>
                </div>
                {node.note && <p className="skill-note">{node.note}</p>}
                {node.evidence.length > 0 && (
                  <ul className="evidence-list">
                    {node.evidence.map((e, i) => <li key={i}>{e}</li>)}
                  </ul>
                )}
                <div className="skill-actions">
                  <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(node)} icon={<Trash2 size={13} />}>删掉</Button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {groups.exploring.length > 0 && (
        <section className="skills-section">
          <div className="section-head">
            <div>
              <h2 className="section-title">探索中</h2>
            </div>
          </div>
          <div className="direction-list">
            {groups.exploring.map((node) => (
              <article key={node.id} className="direction-card">
                <div className="direction-icon"><Compass size={18} /></div>
                <div className="direction-main">
                  <div className="direction-top">
                    <h3>{node.title}</h3>
                    <Tag>{node.subject}</Tag>
                  </div>
                  {node.note && <p>{node.note}</p>}
                  {node.evidence.length > 0 && <p className="muted small">看到过的：{node.evidence.join('；')}</p>}
                </div>
                <div className="direction-actions">
                  <Button variant="outline" size="sm" onClick={() => void setStatus(node, 'learning')}>放进技能栈</Button>
                  <Button variant="ghost" size="sm" icon={<Trash2 size={13} />} onClick={() => setDeleteTarget(node)}>删掉</Button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="skills-section">
        <div className="section-head">
          <div>
            <h2 className="section-title">想学的方向</h2>
          </div>
        </div>
        <div className="direction-list">
          {groups.want.map((node) => (
            <article key={node.id} className="direction-card is-want">
              <div className="direction-icon"><BookOpen size={18} /></div>
              <div className="direction-main">
                <div className="direction-top">
                  <h3>{node.title}</h3>
                  {node.source === 'seed' && <Tag>你提过</Tag>}
                </div>
                {node.note && <p>{node.note}</p>}
              </div>
              <div className="direction-actions">
                <Button variant="outline" size="sm" onClick={() => void setStatus(node, 'exploring')}>开始探索 <ArrowRight size={13} /></Button>
                <Button variant="ghost" size="sm" icon={<Trash2 size={13} />} onClick={() => setDeleteTarget(node)}>删掉</Button>
              </div>
            </article>
          ))}
        </div>
        <div className="add-direction">
          <input
            className="input"
            value={newDirection}
            onChange={(e) => setNewDirection(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void addDirection() }}
            placeholder="还想探索什么？比如：基础乐理、存在主义、镜头语言……"
            maxLength={30}
          />
          <Button variant="outline" icon={<Plus size={15} />} onClick={() => void addDirection()} disabled={!newDirection.trim()}>加一个方向</Button>
        </div>
      </section>

      <ConfirmDialog
        open={!!deleteTarget}
        title={`删除「${deleteTarget?.title || ''}」？`}
        text="只删除这个节点，不会删除任务和笔记。"
        confirmLabel="删除"
        danger
        loading={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
