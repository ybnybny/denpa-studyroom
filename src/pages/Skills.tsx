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
      note: '自己加的方向。还没开始也没关系。',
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
      toast('删掉了。', 'success')
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const total = (nodes || []).length

  return (
    <div className="skills-page page-enter">
      <PageHeader
        eyebrow="SKILL STACK"
        title="知识技能栈"
        sub="不是给自己贴标签。是把“我已经会什么、正在往哪走”摆出来，免得每次都从零开始怀疑自己。"
        action={<Button icon={<RefreshCw size={15} />} onClick={scan} loading={scanning}>重新扫描</Button>}
      />

      <Card className="skills-summary">
        <div>
          <div className="eyebrow mono">CURRENT SIGNAL</div>
          <h2>{total === 0 ? '还没有信号。' : `${groups.stack.length} 个技能节点，${groups.exploring.length} 个正在探索，${groups.want.length} 个想去的方向。`}</h2>
          <p>扫描会看你的任务、笔记、打卡、批改和复习记录。没证据的东西不会硬写成“已掌握”。</p>
        </div>
        <div className="skills-summary-art"><RadioMascot size={125} /></div>
      </Card>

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
              <div className="eyebrow mono">STACK</div>
              <h2 className="section-title">已经在身上的</h2>
              <p className="section-sub">有证据的才放这里。Lv 只是刻度，不是考试。</p>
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
              <div className="eyebrow mono">EXPLORING</div>
              <h2 className="section-title">正在探索</h2>
              <p className="section-sub">还在门口看。不用急着变精通，先知道它长什么样。</p>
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
            <div className="eyebrow mono">DIRECTIONS</div>
            <h2 className="section-title">想去的方向</h2>
            <p className="section-sub">想学但还没开始的，放这里。它们不催你，也不会消失。</p>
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

      <Card className="skills-scan-cta">
        <div>
          <div className="eyebrow mono">SCAN</div>
          <h3>学完一轮，回来扫一次。</h3>
          <p>任务、笔记、批改、复习都会留下痕迹。扫描只读这些痕迹，不会读心。</p>
        </div>
        <Button icon={scanning ? undefined : <Sparkles size={15} />} onClick={scan} loading={scanning}>重新扫描</Button>
      </Card>

      <ConfirmDialog
        open={!!deleteTarget}
        title={`删掉「${deleteTarget?.title || ''}」？`}
        text="只删掉这个节点，不会删你的任务和笔记。"
        confirmLabel="删掉"
        danger
        loading={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
