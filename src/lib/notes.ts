import { db, getSettings, uid } from './db'
import { addReviewItems, addTask, addNote } from './actions'
import { activePlan, getChatContext, renderPlanSummary } from './context'
import { addDays, formatCN, todayStr } from './dates'
import { expandEvents } from './schedule'
import {
  callStructuredTool,
  searchWeb,
  type ApiBlock,
  type ApiMessage,
  type ToolSpec,
} from './ai'
import {
  GRADING_SYSTEM,
  NOTE_SYSTEM,
  NOTE_TOOL_INPUT,
  REVIEW_SYSTEM,
  SKILLS_SYSTEM,
  RESOURCE_SYSTEM,
  TODAY_TASKS_SYSTEM,
} from './prompts'
import { awardXp, checkAchievements } from './progression'
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  clamp,
  cleanText,
  normalizeTaskKind,
  safeUrl,
  uniqueStrings,
} from './validate'
import { CANONICAL_RESOURCES } from '../data/content'
import type {
  AppSettings,
  ChatMessage,
  Conversation,
  GradingProblem,
  GradingResult,
  Note,
  ReviewItem,
  SkillNode,
  SkillStatus,
  TaskKind,
} from './types'

export const NOTE_TOOL: ToolSpec = {
  name: 'save_note',
  description: 'Save a readable study note distilled from the conversation.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      subject: { type: 'string' },
      tags: { type: 'array', items: { type: 'string' } },
      content: { type: 'string' },
    },
    required: ['title', 'subject', 'tags', 'content'],
  },
}

export const GRADING_TOOL: ToolSpec = {
  name: 'submit_grading',
  description: 'Submit the structured grading result for the homework.',
  input_schema: {
    type: 'object',
    properties: {
      subject: { type: 'string' },
      title: { type: 'string' },
      overall: { type: 'string' },
      score: {
        type: 'object',
        properties: { earned: { type: 'number' }, total: { type: 'number' } },
        required: ['earned', 'total'],
      },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      problems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            verdict: { type: 'string', enum: ['correct', 'partial', 'wrong', 'unclear'] },
            yourAnswer: { type: 'string' },
            correctAnswer: { type: 'string' },
            issue: { type: 'string' },
            fix: { type: 'string' },
          },
          required: ['label', 'verdict'],
        },
      },
      summary: { type: 'string' },
      weakPoints: {
        type: 'array',
        items: {
          type: 'object',
          properties: { topic: { type: 'string' }, explanation: { type: 'string' } },
          required: ['topic', 'explanation'],
        },
      },
      next: { type: 'array', items: { type: 'string' } },
    },
    required: ['subject', 'title', 'overall', 'confidence', 'problems', 'summary', 'weakPoints', 'next'],
  },
}

export const REVIEW_TOOL: ToolSpec = {
  name: 'submit_review_items',
  description: 'Save generated review questions.',
  input_schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            answer: { type: 'string' },
            explanation: { type: 'string' },
            subject: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['question', 'answer', 'explanation', 'subject', 'tags'],
        },
      },
    },
    required: ['items'],
  },
}

export const SKILLS_TOOL: ToolSpec = {
  name: 'submit_skills',
  description: 'Save the inferred skill stack and exploration directions.',
  input_schema: {
    type: 'object',
    properties: {
      skills: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            subject: { type: 'string' },
            level: { type: 'integer' },
            status: { type: 'string', enum: ['learning', 'solid', 'exploring'] },
            evidence: { type: 'array', items: { type: 'string' } },
            note: { type: 'string' },
          },
          required: ['title', 'subject', 'level', 'status', 'evidence', 'note'],
        },
      },
      directions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            subject: { type: 'string' },
            note: { type: 'string' },
          },
          required: ['title', 'subject', 'note'],
        },
      },
    },
    required: ['skills', 'directions'],
  },
}

export const RESOURCE_TOOL: ToolSpec = {
  name: 'submit_resources',
  description: 'Save curated learning resources chosen from search results.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      resources: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            url: { type: 'string' },
            type: { type: 'string' },
            why: { type: 'string' },
            use: { type: 'string' },
          },
          required: ['title', 'url', 'type', 'why', 'use'],
        },
      },
    },
    required: ['summary', 'resources'],
  },
}

export const TODAY_TASKS_TOOL: ToolSpec = {
  name: 'submit_today_tasks',
  description: 'Save today\'s checkable tasks generated from schedule, plan and recent progress.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      tasks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            detail: { type: 'string' },
            acceptance: { type: 'string' },
            minutes: { type: 'integer' },
            kind: { type: 'string', enum: ['learn', 'practice', 'review', 'project', 'read', 'write', 'exercise', 'schedule', 'custom'] },
          },
          required: ['title', 'detail', 'acceptance', 'minutes', 'kind'],
        },
      },
    },
    required: ['summary', 'tasks'],
  },
}

function transcript(messages: ChatMessage[], maxChars = 14000): string {
  const lines: string[] = []
  let used = 0
  for (const m of messages) {
    const who = m.role === 'user' ? '学生' : '小灯'
    const content = (m.content || '').slice(0, 2200)
    const imageNote = m.attachments?.length ? `（附了 ${m.attachments.length} 张图片）` : ''
    let line = `${who}：${imageNote}${content}`
    if (m.kind === 'grading' && m.grading) {
      line += `\n[批改结果] ${m.grading.overall}；${m.grading.summary}`
    }
    if (used + line.length > maxChars) {
      lines.push(line.slice(0, Math.max(0, maxChars - used)))
      break
    }
    lines.push(line)
    used += line.length + 2
  }
  return lines.join('\n\n')
}

function cleanNoteContent(content: string): string {
  return content
    .replace(/^\s*(以下是|下面是)[^\n]*\n+/u, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
    .slice(0, 12000)
}

export async function generateNoteFromConversation(
  conversationId: string,
  options: { mode?: 'auto' | 'manual'; settings?: AppSettings; signal?: AbortSignal } = {},
): Promise<Note> {
  const conversation = await db.conversations.get(conversationId)
  if (!conversation) throw new Error('找不到这段对话。')
  const all = await db.messages.where('conversationId').equals(conversationId).sortBy('createdAt')
  const usable = all.filter((m) => m.role === 'assistant' && m.content.trim())
  if (usable.length === 0) throw new Error('这段对话还没有可以整理的回复。')
  const mode = options.mode || 'manual'
  const sliceSize = mode === 'auto'
    ? Math.min(all.length, Math.max(6, (conversation.messagesSinceNote || 4) + 2))
    : Math.min(all.length, 30)
  const selected = all.slice(-sliceSize)
  const settings = options.settings ?? await getSettings()
  const branchNote = conversation.branch ? `这是一条支线，用户当时圈出的内容是：${conversation.branch.selectedText.slice(0, 800)}\n\n` : ''
  const label = conversation.title || '答疑'
  const userText = `${branchNote}对话标题：${label}\n\n以下是这段答疑的记录：\n\n${transcript(selected)}\n\n请把这段内容整理成一篇给人读的笔记，调用 save_note。${NOTE_TOOL_INPUT}`
  const result = await callStructuredTool({
    settings,
    system: NOTE_SYSTEM,
    messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
    tool: NOTE_TOOL,
    toolName: 'save_note',
    thinking: 'low',
    maxTokens: 4000,
    signal: options.signal,
  })
  const raw = asRecord(result.data)
  const content = cleanNoteContent(cleanText(raw.content, 12000))
  if (!content) throw new Error('笔记没有生成出来，再试一次。')
  const note = await addNote({
    title: cleanText(raw.title, 80) || `笔记：${label}`,
    subject: cleanText(raw.subject, 40) || undefined,
    tags: uniqueStrings(raw.tags, 5, 30),
    content,
    sourceConversationId: conversation.id,
    sourceConversationTitle: conversation.title,
    auto: mode === 'auto',
  })
  await db.conversations.update(conversationId, {
    messagesSinceNote: 0,
    noteCount: (conversation.noteCount || 0) + 1,
    updatedAt: Date.now(),
  })
  await checkAchievements()
  return note
}

function normalizeGrading(raw: unknown): GradingResult {
  const obj = asRecord(raw)
  const problems: GradingProblem[] = []
  for (const p of asArray(obj.problems).slice(0, 30)) {
    const po = asRecord(p)
    const label = cleanText(po.label, 40) || `第 ${problems.length + 1} 题`
    const verdictRaw = cleanText(po.verdict, 20)
    const verdict: GradingProblem['verdict'] = ['correct', 'partial', 'wrong', 'unclear'].includes(verdictRaw)
      ? verdictRaw as GradingProblem['verdict']
      : 'unclear'
    problems.push({
      label,
      verdict,
      yourAnswer: cleanText(po.yourAnswer, 400) || undefined,
      correctAnswer: cleanText(po.correctAnswer, 500) || undefined,
      issue: cleanText(po.issue, 500) || undefined,
      fix: cleanText(po.fix, 600) || undefined,
    })
  }
  if (problems.length === 0) {
    problems.push({
      label: '整体',
      verdict: 'unclear',
      issue: '没有看清完整的题目和作答。',
      fix: '把整页作业拍清楚一点，再发一次。',
    })
  }
  const scoreObj = asRecord(obj.score)
  const earned = asNumber(scoreObj.earned, NaN)
  const total = asNumber(scoreObj.total, NaN)
  const score = Number.isFinite(earned) && Number.isFinite(total) && total > 0 && earned >= 0
    ? { earned: Math.round(earned * 10) / 10, total: Math.round(total * 10) / 10 }
    : null
  const confRaw = cleanText(obj.confidence, 10)
  const confidence: GradingResult['confidence'] = ['high', 'medium', 'low'].includes(confRaw)
    ? confRaw as GradingResult['confidence']
    : 'medium'
  const weakPoints = asArray(obj.weakPoints).slice(0, 5).map((w) => {
    const wo = asRecord(w)
    return { topic: cleanText(wo.topic, 60), explanation: cleanText(wo.explanation, 240) }
  }).filter((w) => w.topic)
  return {
    subject: cleanText(obj.subject, 40) || '作业',
    title: cleanText(obj.title, 80) || '作业批改',
    overall: cleanText(obj.overall, 200) || '批改完成，看下面逐题结果。',
    score,
    confidence,
    problems,
    summary: cleanText(obj.summary, 800) || '逐题结果都在下面。',
    weakPoints,
    next: uniqueStrings(obj.next, 4, 140),
  }
}

export function gradingSummaryForAI(grading: GradingResult): string {
  const problems = grading.problems.map((p) => `${p.label}：${p.verdict === 'correct' ? '对' : p.verdict === 'partial' ? '部分对' : p.verdict === 'wrong' ? '错' : '看不清'}${p.issue ? `，${p.issue}` : ''}${p.fix ? `；改法：${p.fix}` : ''}`).join('\n')
  return `学科：${grading.subject}；结果：${grading.overall}\n${grading.summary}\n逐题：\n${problems}\n薄弱点：${grading.weakPoints.map((w) => w.topic).join('、') || '未指出'}`
}

export function gradingPlainText(grading: GradingResult): string {
  const lines = [`【${grading.subject} · ${grading.title}】`, grading.overall]
  if (grading.score) lines.push(`得分：${grading.score.earned} / ${grading.score.total}`)
  for (const p of grading.problems) {
    const verdict = p.verdict === 'correct' ? '对' : p.verdict === 'partial' ? '部分对' : p.verdict === 'wrong' ? '错' : '看不清'
    lines.push(`${p.label}：${verdict}${p.issue ? `。${p.issue}` : ''}${p.fix ? ` 改法：${p.fix}` : ''}`)
  }
  if (grading.summary) lines.push(grading.summary)
  if (grading.next.length) lines.push(`下一步：${grading.next.join('；')}`)
  return lines.join('\n')
}

export async function gradeHomework(input: {
  images: string[]
  text?: string
  settings?: AppSettings
  signal?: AbortSignal
}): Promise<GradingResult> {
  const settings = input.settings ?? await getSettings()
  const content: ApiBlock[] = []
  for (const dataUrl of input.images) {
    const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl)
    if (!match) continue
    let mediaType = match[1].toLowerCase()
    if (mediaType === 'image/jpg') mediaType = 'image/jpeg'
    content.push({ type: 'image', source: { type: 'base64', media_type: mediaType, data: match[2] } })
  }
  const text = (input.text || '').trim()
  content.push({
    type: 'text',
    text: `请批改这份作业。${text ? `用户补充：${text}` : ''}如果有多道题，逐题列出来；看不清的题标 unclear。调用 submit_grading。`,
  })
  const result = await callStructuredTool({
    settings,
    system: GRADING_SYSTEM,
    messages: [{ role: 'user', content }],
    tool: GRADING_TOOL,
    toolName: 'submit_grading',
    thinking: 'high',
    maxTokens: 8000,
    signal: input.signal,
  })
  return normalizeGrading(result.data)
}

export async function addGradingReviewItems(grading: GradingResult, sourceId: string): Promise<ReviewItem[]> {
  const items: Array<{ question: string; answer: string; explanation?: string; subject?: string; tags?: string[] }> = []
  for (const p of grading.problems) {
    if (p.verdict !== 'wrong' && p.verdict !== 'partial') continue
    const topicTags = grading.weakPoints.slice(0, 2).map((w) => w.topic).filter(Boolean)
    const question = `订正${grading.subject}作业里的「${p.label}」。${p.issue ? `上次的问题是：${p.issue}` : '先独立重做一遍，再对答案。'}`
    const answerParts = [
      p.correctAnswer ? `正确答案：${p.correctAnswer}` : '',
      p.fix ? `改法：${p.fix}` : '',
    ].filter(Boolean)
    items.push({
      question,
      answer: answerParts.join('\n') || '对照批改结果，把这一步重新写一遍。',
      explanation: p.fix || p.issue,
      subject: grading.subject,
      tags: topicTags.length ? topicTags : [grading.subject],
    })
  }
  if (items.length === 0 && grading.weakPoints.length > 0) {
    items.push({
      question: `用自己的话解释：${grading.weakPoints[0].topic}。`,
      answer: grading.weakPoints[0].explanation || '看回批改结果和原题。',
      explanation: grading.weakPoints[0].explanation,
      subject: grading.subject,
      tags: grading.weakPoints.map((w) => w.topic).slice(0, 3),
    })
  }
  if (items.length === 0) return []
  return addReviewItems(items, 'grading', sourceId)
}

export async function generateReviewItems(input: {
  count?: number
  topic?: string
  settings?: AppSettings
  signal?: AbortSignal
}): Promise<ReviewItem[]> {
  const settings = input.settings ?? await getSettings()
  const [ctx, plan, notes, sets] = await Promise.all([
    getChatContext(settings),
    activePlan(),
    db.notes.orderBy('updatedAt').reverse().limit(4).toArray(),
    db.problemSets.orderBy('createdAt').reverse().limit(3).toArray(),
  ])
  const count = clamp(Math.round(input.count ?? 5), 1, 10)
  const lines: string[] = [
    `请出 ${count} 道复习题。${input.topic ? `主题：${input.topic}。` : '优先针对薄弱环节。'}`,
    `今天：${ctx.today}。`,
    `薄弱标签：${ctx.weakTags.map((w) => `${w.tag}（权重${w.count}）`).join('、') || '暂无'}。`,
    '',
    '【最近打卡】',
    ...(ctx.recentCheckins.slice(0, 8).map((c) => `- ${c.date} 《${c.taskTitle || '任务'}》${c.status === 'done' ? '完成' : c.status === 'partial' ? '只做了一半' : '没做'}${c.difficulty ? `，难度${c.difficulty}/5` : ''}${c.note ? `，备注：${c.note}` : ''}`)),
    '',
    '【当前规划】',
    renderPlanSummary(plan),
    '',
    '【最近笔记（节选）】',
    ...(notes.length ? notes.map((n) => `- 《${n.title}》：${n.content.replace(/\s+/g, ' ').slice(0, 220)}`) : ['（暂无）']),
    '',
    '【最近习题（节选）】',
    ...(sets.length ? sets.map((s) => `- ${s.title}（${s.problems.map((p) => p.title).slice(0, 4).join('、')}）`) : ['（暂无）']),
    '',
    '调用 submit_review_items。题目要能独立作答，答案明确。',
  ]
  const result = await callStructuredTool({
    settings,
    system: REVIEW_SYSTEM,
    messages: [{ role: 'user', content: [{ type: 'text', text: lines.join('\n') }] }],
    tool: REVIEW_TOOL,
    toolName: 'submit_review_items',
    thinking: 'low',
    maxTokens: 10000,
    signal: input.signal,
  })
  const obj = asRecord(result.data)
  const items: Array<{ question: string; answer: string; explanation?: string; subject?: string; tags?: string[] }> = []
  for (const raw of asArray(obj.items).slice(0, count + 2)) {
    const item = asRecord(raw)
    const question = cleanText(item.question, 1500)
    const answer = cleanText(item.answer, 1500)
    if (!question || !answer) continue
    items.push({
      question,
      answer,
      explanation: cleanText(item.explanation, 1200) || undefined,
      subject: cleanText(item.subject, 40) || input.topic || undefined,
      tags: uniqueStrings(item.tags, 4, 30),
    })
  }
  if (items.length === 0) throw new Error('这次没出成题，再试一次。')
  return addReviewItems(items, 'ai')
}

export async function generateSkillsScan(input: { settings?: AppSettings; signal?: AbortSignal } = {}): Promise<{ added: number; updated: number; directions: number }> {
  const settings = input.settings ?? await getSettings()
  const [tasks, checkins, notes, plans, reviews, sets, messages, existing] = await Promise.all([
    db.tasks.toArray(),
    db.checkins.toArray(),
    db.notes.orderBy('updatedAt').reverse().limit(12).toArray(),
    db.plans.orderBy('updatedAt').reverse().limit(3).toArray(),
    db.reviewItems.toArray(),
    db.problemSets.orderBy('createdAt').reverse().limit(5).toArray(),
    db.messages.filter((m) => m.role === 'user').reverse().limit(40).toArray(),
    db.skills.toArray(),
  ])
  const taskMap = new Map(tasks.map((t) => [t.id, t]))
  const checkinMap = new Map(checkins.map((c) => [c.taskId, c]))
  const doneTasks = tasks.filter((t) => t.status === 'done' || t.status === 'partial').slice(-40)
  const lines: string[] = [
    `请根据下面的学习痕迹，整理技能栈与探索方向。今天：${todayStr()}。`,
    `用户兴趣方向：${settings.interests.join('、') || '未填写'}。`,
    '',
    '【已完成/进行中的任务】',
    ...(doneTasks.length
      ? doneTasks.map((t) => `- ${t.date} ${t.title}（${t.status === 'done' ? '完成' : '一半'}；验收：${t.acceptance}）${checkinMap.get(t.id)?.note ? `；备注：${checkinMap.get(t.id)?.note}` : ''}`)
      : ['（暂无）']),
    '',
    '【笔记】',
    ...(notes.length ? notes.map((n) => `- 《${n.title}》${n.subject ? `（${n.subject}）` : ''}${n.tags.length ? ` 标签：${n.tags.join('、')}` : ''}`) : ['（暂无）']),
    '',
    '【规划】',
    ...(plans.length ? plans.map((p) => `- 《${p.title}》：${p.goal}；阶段：${p.phases.map((ph) => ph.title).join('、')}`) : ['（暂无）']),
    '',
    '【复习卡】',
    ...(reviews.length ? reviews.slice(0, 16).map((r) => `- ${r.tags.join('、') || '未分类'}（复习${r.reps}次，忘${r.lapses}次）`) : ['（暂无）']),
    '',
    '【习题集】',
    ...(sets.length ? sets.map((s) => `- ${s.title}：${s.problems.map((p) => `${p.title}(${p.status === 'done' ? '完成' : p.status === 'stuck' ? '卡住' : '未做'})`).join('、')}`) : ['（暂无）']),
    '',
    '【最近提问标题】',
    ...(messages.slice(0, 20).map((m) => `- ${m.content.replace(/\s+/g, ' ').slice(0, 80)}`)),
    '',
    '【已有技能节点（可更新，不要重复新增）】',
    ...(existing.length ? existing.map((s) => `- ${s.title}（${s.subject}，${s.status}，Lv${s.level}）`) : ['（暂无）']),
    '',
    '调用 submit_skills。没有证据就不要硬编。',
  ]
  const result = await callStructuredTool({
    settings,
    system: SKILLS_SYSTEM,
    messages: [{ role: 'user', content: [{ type: 'text', text: lines.join('\n') }] }],
    tool: SKILLS_TOOL,
    toolName: 'submit_skills',
    thinking: 'low',
    maxTokens: 5000,
    signal: input.signal,
  })
  const obj = asRecord(result.data)
  const now = Date.now()
  const byTitle = new Map(existing.map((s) => [s.title.trim().toLowerCase(), s]))
  let added = 0
  let updated = 0
  for (const raw of asArray(obj.skills).slice(0, 15)) {
    const so = asRecord(raw)
    const title = cleanText(so.title, 60)
    const subject = cleanText(so.subject, 30) || '通用'
    if (!title) continue
    const level = clamp(Math.round(asNumber(so.level, 1)), 0, 5)
    const statusRaw = cleanText(so.status, 20)
    const status: SkillStatus = statusRaw === 'solid' ? 'solid' : statusRaw === 'exploring' ? 'exploring' : 'learning'
    const evidence = uniqueStrings(so.evidence, 5, 140)
    const note = cleanText(so.note, 220) || undefined
    const key = title.toLowerCase()
    const found = byTitle.get(key)
    if (found) {
      const next: SkillNode = {
        ...found,
        title,
        subject,
        level: Math.max(found.level, level),
        status: status === 'learning' && found.status === 'solid' ? 'solid' : status,
        evidence: uniqueStrings([...evidence, ...found.evidence], 5, 140),
        note: note || found.note,
        updatedAt: now,
      }
      await db.skills.put(next)
      byTitle.set(key, next)
      updated++
    } else {
      const node: SkillNode = {
        id: uid('skill'),
        title,
        subject,
        level,
        status,
        evidence,
        note,
        source: 'ai',
        createdAt: now,
        updatedAt: now,
      }
      await db.skills.put(node)
      byTitle.set(key, node)
      added++
    }
  }
  let directions = 0
  for (const raw of asArray(obj.directions).slice(0, 5)) {
    const do_ = asRecord(raw)
    const title = cleanText(do_.title, 60)
    if (!title) continue
    const key = title.toLowerCase()
    if (byTitle.has(key)) continue
    const node: SkillNode = {
      id: uid('skill'),
      title,
      subject: cleanText(do_.subject, 30) || '探索',
      level: 0,
      status: 'want',
      evidence: [],
      note: cleanText(do_.note, 200) || '还在门口看看。',
      source: 'ai',
      createdAt: now,
      updatedAt: now,
    }
    await db.skills.put(node)
    byTitle.set(key, node)
    directions++
  }
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'skills' } }))
  return { added, updated, directions }
}

export async function generateResources(input: {
  query: string
  settings?: AppSettings
  signal?: AbortSignal
}): Promise<{ summary: string; resources: Array<{ title: string; url: string; type: string; why: string; use: string }>; searchCount: number }> {
  const settings = input.settings ?? await getSettings()
  const query = cleanText(input.query, 200)
  if (!query) throw new Error('先输入想找什么。')
  const search = await searchWeb(`${query} 学习资料 教程 推荐`, settings, { maxUses: 2, signal: input.signal })
  const results = search.results.slice(0, 12)
  const canonical = CANONICAL_RESOURCES.filter((r) => {
    const q = query.toLowerCase()
    if (/c\+\+|cpp|stl|指针|引用/.test(q) && /cppreference/i.test(r.title)) return true
    if (/算法|数据结构|图论|dp|动态规划|二分|搜索|树|排序/.test(q) && /OI Wiki/i.test(r.title)) return true
    if (/cs61a|python|sicp|程序/.test(q) && /CS61A/i.test(r.title)) return true
    if (/oj|刷题|题单|洛谷|codeforces|atcoder|acwing|leetcode/.test(q) && /OJ|洛谷|Codeforces|AtCoder|AcWing|LeetCode/.test(r.title + r.type)) return true
    return false
  }).slice(0, 3)
  const candidates = [
    ...results.map((r) => `- ${r.title} | ${r.url} | ${(r.snippet || '').replace(/\s+/g, ' ').slice(0, 240)}`),
    ...canonical.map((r) => `- ${r.title} | ${r.url} | ${r.note}`),
  ]
  const lines = [
    `用户想找：${query}`,
    '',
    '【搜索结果（只能引用这些 URL）】',
    ...(candidates.length ? candidates : ['（这次搜索没有返回结果）']),
    '',
    '调用 submit_resources。最多 8 条；只选真正值得看的。',
  ]
  if (candidates.length === 0) {
    return {
      summary: '这次没搜到可靠的结果。换个说法，或者直接去“常去的地方”里找。',
      resources: [],
      searchCount: 0,
    }
  }
  const result = await callStructuredTool({
    settings,
    system: RESOURCE_SYSTEM,
    messages: [{ role: 'user', content: [{ type: 'text', text: lines.join('\n') }] }],
    tool: RESOURCE_TOOL,
    toolName: 'submit_resources',
    thinking: 'low',
    maxTokens: 4000,
    signal: input.signal,
  })
  const obj = asRecord(result.data)
  const allowed = new Set<string>([...results.map((r) => r.url), ...canonical.map((r) => r.url)])
  const resources: Array<{ title: string; url: string; type: string; why: string; use: string }> = []
  for (const raw of asArray(obj.resources).slice(0, 8)) {
    const ro = asRecord(raw)
    const url = safeUrl(ro.url)
    const title = cleanText(ro.title, 140)
    if (!url || !allowed.has(url) || !title) continue
    if (resources.some((r) => r.url === url)) continue
    resources.push({
      title,
      url,
      type: cleanText(ro.type, 20) || '资料',
      why: cleanText(ro.why, 260) || '值得看一眼。',
      use: cleanText(ro.use, 220) || '按自己的节奏看。',
    })
  }
  return {
    summary: cleanText(obj.summary, 300) || '挑了几条能用的。',
    resources,
    searchCount: results.length,
  }
}

export async function generateTodayTasks(input: {
  settings?: AppSettings
  signal?: AbortSignal
  date?: string
} = {}): Promise<{ summary: string; tasks: Awaited<ReturnType<typeof addTask>>[] }> {
  const settings = input.settings ?? await getSettings()
  const today = input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : todayStr()
  const [ctx, allEvents, existing] = await Promise.all([
    getChatContext(settings),
    db.schedule.toArray(),
    db.tasks.where('date').equals(today).toArray(),
  ])
  const dayEvents = expandEvents(allEvents, today, today).map((o) => o.event)
  const lines: string[] = [
    `请为 ${today}（${formatCN(today)}）安排 2-5 个可打卡任务。`,
    `用户每天大概能学 ${settings.dailyMinutes} 分钟。`,
    '',
    '【今天的固定日程】',
    ...(dayEvents.length ? dayEvents.map((e) => `- ${e.startTime || '全天'}${e.endTime ? `-${e.endTime}` : ''} ${e.title}${e.note ? `（${e.note}）` : ''}`) : ['（没有固定日程）']),
    '',
    '【当前学习规划】',
    renderPlanSummary(ctx.activePlan),
    '',
    '【今天已有的任务（不要重复）】',
    ...(existing.length ? existing.map((t) => `- ${t.title}（${t.status}，验收：${t.acceptance}）`) : ['（暂无）']),
    '',
    '【最近打卡】',
    ...(ctx.recentCheckins.slice(0, 6).map((c) => `- ${c.date} 《${c.taskTitle || '任务'}》${c.status === 'done' ? '完成' : c.status === 'partial' ? '一半' : '没做'}${c.note ? `；${c.note}` : ''}`)),
    '',
    '【薄弱标签】',
    ctx.weakTags.map((w) => w.tag).join('、') || '暂无',
    '',
    '调用 submit_today_tasks。任务要具体、可验收，能在一个时间段内完成。',
    '如果当前没有学习规划、今天只有固定日程：只围绕日程安排准备/执行/复盘，最多 3 个任务，不要凭空加无关学科。',
  ]
  const result = await callStructuredTool({
    settings,
    system: TODAY_TASKS_SYSTEM,
    messages: [{ role: 'user', content: [{ type: 'text', text: lines.join('\n') }] }],
    tool: TODAY_TASKS_TOOL,
    toolName: 'submit_today_tasks',
    thinking: 'low',
    maxTokens: 4000,
    signal: input.signal,
  })
  const obj = asRecord(result.data)
  const created: Awaited<ReturnType<typeof addTask>>[] = []
  for (const raw of asArray(obj.tasks).slice(0, 6)) {
    const to = asRecord(raw)
    const title = cleanText(to.title, 80)
    if (!title) continue
    const minutes = clamp(Math.round(asNumber(to.minutes, 30)), 5, 240)
    const kind: TaskKind = normalizeTaskKind(to.kind)
    const task = await addTask({
      title,
      detail: cleanText(to.detail, 300) || undefined,
      acceptance: cleanText(to.acceptance, 160) || '完成这件事，并写下一句话总结。',
      date: today,
      minutes,
      kind,
      source: 'today',
    })
    created.push(task)
  }
  if (created.length === 0) throw new Error('这次没有排出任务，再试一次。')
  return { summary: cleanText(obj.summary, 300) || '今天的安排排好了。', tasks: created }
}

export async function regenerateNote(noteId: string, settings?: AppSettings): Promise<Note> {
  const note = await db.notes.get(noteId)
  if (!note) throw new Error('找不到这篇笔记。')
  if (!note.sourceConversationId) throw new Error('这篇笔记没有来源对话，不能自动重写。')
  const conv = await db.conversations.get(note.sourceConversationId)
  if (conv) {
    await db.conversations.update(conv.id, { messagesSinceNote: conv.messageCount || 10 })
  }
  return generateNoteFromConversation(note.sourceConversationId, { mode: 'manual', settings })
}

export { addNote }
