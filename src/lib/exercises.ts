import { db, getSettings, uid } from './db'
import { todayStr } from './dates'
import { callStructuredTool, searchWeb, type ApiMessage, type ToolSpec } from './ai'
import { EXERCISE_AI_SYSTEM, EXERCISE_OJ_SYSTEM } from './prompts'
import { activePlan, getChatContext, renderPlanSummary } from './context'
import { addTask, addReviewItems, checkinTask } from './actions'
import { awardXp, checkAchievements } from './progression'
import { OJ_LIST } from '../data/content'
import {
  asArray,
  asNumber,
  asRecord,
  clamp,
  cleanText,
  uniqueStrings,
} from './validate'
import type { AppSettings, OjId, Problem, ProblemSet, ReviewItem } from './types'

export type ExerciseSource = 'ai' | 'oj'
export type ExerciseDifficulty = 'easy' | 'medium' | 'hard'

export const EXERCISE_AI_TOOL: ToolSpec = {
  name: 'submit_exercises',
  description: 'Save a set of self-contained practice problems.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      topic: { type: 'string' },
      problems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            statement: { type: 'string' },
            hint: { type: 'string' },
            answer: { type: 'string' },
            explanation: { type: 'string' },
            difficulty: { type: 'string', enum: ['入门', '进阶', '挑战'] },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'statement', 'hint', 'answer', 'explanation', 'difficulty', 'tags'],
        },
      },
    },
    required: ['title', 'topic', 'problems'],
  },
}

export const EXERCISE_OJ_TOOL: ToolSpec = {
  name: 'submit_oj_exercises',
  description: 'Save selected OJ problems from the provided candidates.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      problems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            url: { type: 'string' },
            source: { type: 'string' },
            difficulty: { type: 'string', enum: ['入门', '进阶', '挑战'] },
            why: { type: 'string' },
            hint: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'url', 'source', 'difficulty', 'why', 'hint', 'tags'],
        },
      },
    },
    required: ['title', 'problems'],
  },
}

export class ExerciseError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ExerciseError'
    this.code = code
  }
}

interface CfProblem {
  contestId: number
  index: string
  name: string
  rating?: number
  tags?: string[]
}

let cfCache: { at: number; problems: CfProblem[] } | null = null

const CF_TAG_RULES: Array<{ pattern: RegExp; tags: string[] }> = [
  { pattern: /二分|binary/i, tags: ['binary search'] },
  { pattern: /动态规划|\bdp\b|背包/i, tags: ['dp'] },
  { pattern: /贪心|greedy/i, tags: ['greedy'] },
  { pattern: /最短路|dijkstra|floyd|bellman/i, tags: ['shortest paths'] },
  { pattern: /最小生成树|\bmst\b|kruskal|prim/i, tags: ['mst'] },
  { pattern: /图论|graph|拓扑|欧拉|连通/i, tags: ['graphs'] },
  { pattern: /树|tree|dfs|bfs|搜索/i, tags: ['trees', 'dfs and similar'] },
  { pattern: /并查集|dsu|union/i, tags: ['dsu'] },
  { pattern: /线段树|树状数组|fenwick|segment/i, tags: ['segment tree', 'data structures'] },
  { pattern: /栈|队列|链表|堆|优先队列|单调/i, tags: ['data structures', 'stacks', 'queues'] },
  { pattern: /字符串|string|kmp|hash|trie|字典树/i, tags: ['strings', 'hashing', 'tries'] },
  { pattern: /数论|math|gcd|素数|质数|欧拉|组合|概率|期望/i, tags: ['math', 'number theory', 'combinatorics', 'probabilities'] },
  { pattern: /模拟|实现|implementation/i, tags: ['implementation'] },
  { pattern: /排序|sort/i, tags: ['sortings'] },
  { pattern: /分治|递归|divide/i, tags: ['divide and conquer'] },
  { pattern: /位运算|bitmask|状态压缩/i, tags: ['bitmasks'] },
  { pattern: /双指针|滑动窗口|two pointers/i, tags: ['two pointers'] },
  { pattern: /构造|construct/i, tags: ['constructive algorithms'] },
  { pattern: /交互|interactive/i, tags: ['interactive'] },
  { pattern: /几何|geometry/i, tags: ['geometry'] },
]

function cfTagsFor(topic: string): string[] {
  const tags = new Set<string>()
  for (const rule of CF_TAG_RULES) {
    if (rule.pattern.test(topic)) rule.tags.forEach((t) => tags.add(t))
  }
  return [...tags]
}

function ratingRange(difficulty: ExerciseDifficulty): [number, number] {
  if (difficulty === 'easy') return [800, 1200]
  if (difficulty === 'hard') return [1900, 2400]
  return [1300, 1800]
}

function difficultyLabel(difficulty: ExerciseDifficulty): string {
  return difficulty === 'easy' ? '入门' : difficulty === 'hard' ? '挑战' : '进阶'
}

function fetchJsonWithTimeout(url: string, timeoutMs: number, outerSignal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const onOuterAbort = () => controller.abort()
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true })
    fetch(url, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json()
      })
      .then(resolve)
      .catch(reject)
      .finally(() => {
        clearTimeout(timer)
        outerSignal?.removeEventListener('abort', onOuterAbort)
      })
  })
}

async function codeforcesCandidates(topic: string, difficulty: ExerciseDifficulty, signal?: AbortSignal, limit = 22): Promise<Array<{ title: string; url: string; source: string; note: string }>> {
  try {
    if (!cfCache || Date.now() - cfCache.at > 30 * 60 * 1000) {
      const data = await fetchJsonWithTimeout('https://codeforces.com/api/problemset.problems', 12000, signal) as {
        status?: string
        result?: { problems?: CfProblem[] }
      }
      if (data.status !== 'OK' || !Array.isArray(data.result?.problems)) return []
      cfCache = { at: Date.now(), problems: data.result.problems.filter((p) => p.contestId && p.index && p.name) }
    }
    const all = cfCache.problems
    const tags = cfTagsFor(topic)
    const [lo, hi] = ratingRange(difficulty)
    let pool = all.filter((p) => {
      if (!p.rating || p.rating < lo - 100 || p.rating > hi + 150) return false
      if (tags.length === 0) return false
      return (p.tags || []).some((t) => tags.includes(t))
    })
    if (pool.length < 8) {
      pool = all.filter((p) => p.rating && p.rating >= lo - 100 && p.rating <= hi + 150 && (p.index === 'A' || p.index === 'B' || p.index === 'C'))
    }
    if (pool.length > limit) {
      const target = (lo + hi) / 2
      pool = [...pool].sort((a, b) => Math.abs((a.rating || 0) - target) - Math.abs((b.rating || 0) - target))
      // de-duplicate by problem name to avoid near-identical variants
      const seen = new Set<string>()
      const picked: CfProblem[] = []
      for (const p of pool) {
        if (seen.has(p.name)) continue
        seen.add(p.name)
        picked.push(p)
        if (picked.length >= limit) break
      }
      pool = picked
    }
    return pool.slice(0, limit).map((p) => ({
      title: `${p.name} (${p.contestId}${p.index})`,
      url: `https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`,
      source: 'Codeforces',
      note: `rating ${p.rating}；tags: ${(p.tags || []).slice(0, 5).join(', ')}`,
    }))
  } catch {
    return []
  }
}

function directOjUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    const host = url.hostname.replace(/^www\./, '')
    if (host === 'luogu.com.cn') {
      const m = /\/problem\/([A-Za-z]?\d+|[A-Za-z]\d+)/.exec(url.pathname)
      if (m) return `https://www.luogu.com.cn/problem/${m[1].toUpperCase()}`
      return null
    }
    if (host === 'codeforces.com') {
      const m = /\/problemset\/problem\/(\d+)\/([A-Z]\d?)/.exec(url.pathname) || /\/contest\/(\d+)\/problem\/([A-Z]\d?)/.exec(url.pathname)
      if (m) return `https://codeforces.com/problemset/problem/${m[1]}/${m[2]}`
      return null
    }
    if (host === 'atcoder.jp') {
      const m = /\/contests\/([^/]+)\/tasks\/([^/]+)/.exec(url.pathname)
      if (m) return `https://atcoder.jp/contests/${m[1]}/tasks/${m[2]}`
      return null
    }
    if (host === 'acwing.com') {
      const m = /\/problem\/content\/(\d+)/.exec(url.pathname)
      if (m) return `https://www.acwing.com/problem/content/${m[1]}/`
      return null
    }
    if (host === 'leetcode.cn' || host === 'leetcode.com') {
      const m = /\/problems\/([^/]+)/.exec(url.pathname)
      if (m) return `https://leetcode.cn/problems/${m[1]}/`
      return null
    }
    if (host === 'nowcoder.com') {
      if (/\/practice\/|\/exam\/|\/questionTerminal\//.test(url.pathname)) return url.toString()
      return null
    }
    if (host === 'loj.ac') {
      const m = /\/problem\/(\d+)/.exec(url.pathname)
      if (m) return `https://loj.ac/p/${m[1]}`
      return null
    }
    return null
  } catch {
    return null
  }
}

function sourceFromUrl(url: string): string {
  if (url.includes('luogu.com.cn')) return '洛谷'
  if (url.includes('codeforces.com')) return 'Codeforces'
  if (url.includes('atcoder.jp')) return 'AtCoder'
  if (url.includes('acwing.com')) return 'AcWing'
  if (url.includes('leetcode.cn') || url.includes('leetcode.com')) return 'LeetCode'
  if (url.includes('nowcoder.com')) return '牛客'
  if (url.includes('loj.ac')) return 'LibreOJ'
  return 'OJ'
}

export interface OjCandidate {
  title: string
  url: string
  source: string
  note: string
}

async function gatherOjCandidates(input: {
  topic: string
  difficulty: ExerciseDifficulty
  sites: OjId[]
  settings: AppSettings
  signal?: AbortSignal
}): Promise<OjCandidate[]> {
  const candidates: OjCandidate[] = []
  const seen = new Set<string>()
  const add = (c: OjCandidate) => {
    if (!c.url || seen.has(c.url)) return
    seen.add(c.url)
    candidates.push(c)
  }
  if (input.sites.includes('codeforces')) {
    for (const c of await codeforcesCandidates(input.topic, input.difficulty, input.signal)) add(c)
  }
  const siteNames = input.sites.map((id) => OJ_LIST.find((o) => o.id === id)?.name || id)
  const chineseSites = input.sites.filter((s) => ['luogu', 'acwing', 'leetcode', 'nowcoder', 'loj'].includes(s))
  const intlSites = input.sites.filter((s) => ['codeforces', 'atcoder', 'leetcode'].includes(s))
  const queries: string[] = []
  if (chineseSites.length > 0) {
    const names = chineseSites.map((id) => OJ_LIST.find((o) => o.id === id)?.name || id).join(' ')
    queries.push(`${input.topic} ${names} 题目 题解`)
  }
  if (intlSites.length > 0 && !(intlSites.length === 1 && intlSites[0] === 'leetcode' && chineseSites.length > 0)) {
    const names = intlSites.map((id) => OJ_LIST.find((o) => o.id === id)?.name || id).join(' ')
    queries.push(`${input.topic} ${names} problem statement`)
  }
  if (queries.length === 0) queries.push(`${input.topic} ${siteNames.join(' ')} 题目`)
  const settled = await Promise.allSettled(queries.slice(0, 2).map((q) => searchWeb(q, input.settings, { maxUses: 1, signal: input.signal })))
  for (const item of settled) {
    if (item.status !== 'fulfilled') continue
    for (const r of item.value.results.slice(0, 10)) {
      const direct = directOjUrl(r.url)
      if (direct) {
        add({ title: r.title.replace(/\s*[-|–].*$/, '').slice(0, 90), url: direct, source: sourceFromUrl(direct), note: `搜索结果：${(r.snippet || '').replace(/\s+/g, ' ').slice(0, 100)}` })
        continue
      }
      // Luogu problem IDs often appear in tutorial titles/snippets; construct a direct problem link.
      const text = `${r.title} ${r.snippet || ''}`
      const pids = new Set<string>()
      for (const m of text.matchAll(/\b(P\d{3,5})\b/g)) pids.add(m[1])
      if (pids.size > 0 && input.sites.includes('luogu')) {
        for (const pid of [...pids].slice(0, 3)) {
          add({ title: `${pid}（来自搜索结果：${r.title.slice(0, 50)}）`, url: `https://www.luogu.com.cn/problem/${pid}`, source: '洛谷', note: '题号来自搜索结果；打开后以页面题面为准。' })
        }
      }
    }
  }
  return candidates.slice(0, 36)
}

function buildAiSetContext(ctx: Awaited<ReturnType<typeof getChatContext>>, plan: Awaited<ReturnType<typeof activePlan>>, existingTitles: string[]): string {
  return [
    `今天：${ctx.today}`,
    `用户兴趣：${ctx.settings.interests.join('、') || '未填写'}`,
    `薄弱标签：${ctx.weakTags.map((w) => w.tag).join('、') || '暂无'}`,
    '',
    '【最近打卡】',
    ...(ctx.recentCheckins.slice(0, 6).map((c) => `- ${c.date} 《${c.taskTitle || '任务'}》${c.status === 'done' ? '完成' : c.status === 'partial' ? '一半' : '没做'}${c.difficulty ? `，难度${c.difficulty}/5` : ''}${c.note ? `，备注：${c.note}` : ''}`)),
    '',
    '【当前规划】',
    renderPlanSummary(plan),
    '',
    '【技能栈】',
    ...(ctx.skills.filter((s) => s.status !== 'want').slice(0, 12).map((s) => `- ${s.title}（${s.status}，Lv${s.level}）`)),
    '',
    '【最近做过的题（避免重复）】',
    ...(existingTitles.length ? existingTitles.slice(0, 12).map((t) => `- ${t}`) : ['（暂无）']),
  ].join('\n')
}

export interface GenerateExerciseInput {
  topic?: string
  count?: number
  difficulty?: ExerciseDifficulty
  source: ExerciseSource
  ojSites?: OjId[]
  addTask?: boolean
  settings?: AppSettings
  signal?: AbortSignal
}

export async function generateExerciseSet(input: GenerateExerciseInput): Promise<{ set: ProblemSet; taskId?: string; notes?: string }> {
  const settings = input.settings ?? await getSettings()
  const source = input.source
  const count = clamp(Math.round(input.count ?? 5), 1, source === 'oj' ? 8 : 10)
  const difficulty: ExerciseDifficulty = input.difficulty || 'medium'
  const [ctx, plan, existingSets] = await Promise.all([
    getChatContext(settings),
    activePlan(),
    db.problemSets.orderBy('createdAt').reverse().limit(8).toArray(),
  ])
  const topic = cleanText(input.topic, 120) || ctx.weakTags[0]?.tag || plan?.subject || settings.interests[0] || '最近学的内容'
  const existingTitles = existingSets.flatMap((s) => s.problems.map((p) => p.title))
  let set: ProblemSet | null = null
  let notes = ''

  if (source === 'ai') {
    const userText = [
      `主题：${topic}`,
      `数量：${count} 道`,
      `难度：${difficultyLabel(difficulty)}（入门=基础直接应用；进阶=需要两三步；挑战=综合/需要转个弯）`,
      `用户水平：${plan?.level || '按中等基础处理'}`,
      '',
      '【学习背景】',
      buildAiSetContext(ctx, plan, existingTitles),
      '',
      '调用 submit_exercises。题目要能独立作答，答案必须正确；不要出重复题。',
    ].join('\n')
    const result = await callStructuredTool({
      settings,
      system: EXERCISE_AI_SYSTEM,
      messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
      tool: EXERCISE_AI_TOOL,
      toolName: 'submit_exercises',
      thinking: 'high',
      maxTokens: 14000,
      signal: input.signal,
    })
    const obj = asRecord(result.data)
    const problems: Problem[] = []
    for (const raw of asArray(obj.problems).slice(0, count + 2)) {
      const po = asRecord(raw)
      const title = cleanText(po.title, 100)
      const statement = cleanText(po.statement, 4000)
      const answer = cleanText(po.answer, 2500)
      if (!title || !statement || !answer) continue
      const d = cleanText(po.difficulty, 10) || difficultyLabel(difficulty)
      problems.push({
        id: uid('prob'),
        title,
        source: 'ai',
        statement,
        hint: cleanText(po.hint, 1200) || undefined,
        answer,
        explanation: cleanText(po.explanation, 2500) || undefined,
        difficulty: ['入门', '进阶', '挑战'].includes(d) ? d : difficultyLabel(difficulty),
        tags: uniqueStrings(po.tags, 4, 24),
        status: 'todo',
        rewarded: false,
      })
    }
    if (problems.length === 0) throw new ExerciseError('EMPTY_SET', '这次没出成题，再试一次。')
    set = {
      id: uid('set'),
      title: cleanText(obj.title, 90) || `${topic} · ${difficultyLabel(difficulty)}练习`,
      topic: cleanText(obj.topic, 90) || topic,
      subject: plan?.subject,
      source: 'ai',
      difficulty: difficultyLabel(difficulty),
      problems,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      xpAwarded: false,
    }
  } else {
    const sites: OjId[] = (input.ojSites && input.ojSites.length ? input.ojSites : settings.preferredOjs?.length ? settings.preferredOjs : ['luogu', 'codeforces'] as OjId[]).slice(0, 6)
    const candidates = await gatherOjCandidates({ topic, difficulty, sites, settings, signal: input.signal })
    if (candidates.length === 0) {
      throw new ExerciseError('NO_OJ', '这批 OJ 没搜到可靠的题目。换一个主题或 OJ 再试，或者先用“AI 出题”。')
    }
    const siteNames = sites.map((id) => OJ_LIST.find((o) => o.id === id)?.name || id)
    const candidateLines = candidates.map((c) => `- ${c.title} | ${c.url} | ${c.source} | ${c.note}`)
    const userText = [
      `主题：${topic}`,
      `数量：最多 ${count} 道`,
      `难度：${difficultyLabel(difficulty)}`,
      `目标 OJ：${siteNames.join('、')}`,
      '',
      '【候选题目（只能从这些里面选，url 必须原样复制）】',
      ...candidateLines,
      '',
      `只选真实可确认的题；最多 ${count} 道，宁缺毋滥。调用 submit_oj_exercises。`,
    ].join('\n')
    const result = await callStructuredTool({
      settings,
      system: EXERCISE_OJ_SYSTEM,
      messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
      tool: EXERCISE_OJ_TOOL,
      toolName: 'submit_oj_exercises',
      thinking: 'low',
      maxTokens: 5000,
      signal: input.signal,
    })
    const obj = asRecord(result.data)
    const allowed = new Map(candidates.map((c) => [c.url, c]))
    const problems: Problem[] = []
    const rejected: string[] = []
    for (const raw of asArray(obj.problems).slice(0, count + 2)) {
      const po = asRecord(raw)
      const url = cleanText(po.url, 500)
      const cand = allowed.get(url)
      if (!cand) {
        rejected.push(cleanText(po.title, 60) || url)
        continue
      }
      const title = cleanText(po.title, 100) || cand.title
      if (problems.some((p) => p.url === url)) continue
      const d = cleanText(po.difficulty, 10)
      problems.push({
        id: uid('prob'),
        title,
        source: 'oj',
        oj: cleanText(po.source, 30) || cand.source,
        url,
        why: cleanText(po.why, 300) || undefined,
        hint: cleanText(po.hint, 800) || undefined,
        difficulty: ['入门', '进阶', '挑战'].includes(d) ? d : difficultyLabel(difficulty),
        tags: uniqueStrings(po.tags, 4, 24),
        status: 'todo',
        rewarded: false,
      })
    }
    if (problems.length === 0) {
      throw new ExerciseError('BAD_OJ', '模型没有从候选题里选出可靠的题。再试一次，或者换一个 OJ。')
    }
    const title = cleanText(obj.title, 90) || `${topic} · ${siteNames.slice(0, 2).join('/')} 题单`
    set = {
      id: uid('set'),
      title,
      topic,
      subject: plan?.subject,
      source: 'oj',
      difficulty: difficultyLabel(difficulty),
      problems,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      xpAwarded: false,
    }
    notes = rejected.length ? `有 ${rejected.length} 道候选链接不可靠，已丢掉。` : ''
  }

  if (!set) throw new ExerciseError('EMPTY_SET', '这次没出成题，再试一次。')
  let taskId: string | undefined
  if (input.addTask !== false) {
    const minutes = clamp(count * (source === 'oj' ? 18 : 14), 20, 300)
    const task = await addTask({
      title: `完成习题集：${set.title}`.slice(0, 100),
      detail: set.topic,
      acceptance: `独立完成 ${count} 道题；卡住的题写下卡在哪一步。`,
      date: todayStr(),
      minutes,
      kind: 'exercise',
      source: 'exercise',
    })
    taskId = task.id
    set.taskId = task.id
  }
  await db.problemSets.put(set)
  await awardXp(10, '生成习题')
  await checkAchievements()
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'problemSets' } }))
  return { set, taskId, notes: notes || undefined }
}

export async function getProblemSet(id: string): Promise<ProblemSet | undefined> {
  return db.problemSets.get(id)
}

export async function updateProblemStatus(setId: string, problemId: string, status: Problem['status']): Promise<ProblemSet | null> {
  const set = await db.problemSets.get(setId)
  if (!set) return null
  const index = set.problems.findIndex((p) => p.id === problemId)
  if (index < 0) return set
  const problem = set.problems[index]
  if (problem.status === status) return set
  const wasDone = problem.status === 'done'
  const nextProblem: Problem = { ...problem, status }
  const problems = [...set.problems]
  problems[index] = nextProblem
  let nextSet: ProblemSet = { ...set, problems, updatedAt: Date.now() }
  if (status === 'done' && !wasDone && !problem.rewarded) {
    nextProblem.rewarded = true
    await awardXp(5, '做对一道题')
  }
  const allDone = nextSet.problems.length > 0 && nextSet.problems.every((p) => p.status === 'done')
  if (allDone && !nextSet.xpAwarded) {
    if (nextSet.taskId) {
      const task = await db.tasks.get(nextSet.taskId)
      if (task && task.status === 'todo') {
        await checkinTask(task.id, { status: 'done', note: '习题集全部做完' })
      }
    }
    nextSet = { ...nextSet, xpAwarded: true }
    await awardXp(20, '刷完一套题')
  }
  await db.problemSets.put(nextSet)
  await checkAchievements()
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'problemSets' } }))
  return nextSet
}

export async function addProblemToReview(setId: string, problemId: string): Promise<ReviewItem[]> {
  const set = await db.problemSets.get(setId)
  const problem = set?.problems.find((p) => p.id === problemId)
  if (!set || !problem) return []
  const answerParts: string[] = []
  if (problem.url) answerParts.push(`题目入口：${problem.url}`)
  if (problem.answer) answerParts.push(`答案：${problem.answer}`)
  if (problem.hint) answerParts.push(`提示：${problem.hint}`)
  if (problem.explanation) answerParts.push(`解析：${problem.explanation}`)
  const items = await addReviewItems([{
    question: `重做这道题：${problem.title}${problem.oj ? `（${problem.oj}）` : ''}。先自己写一遍，再对答案。`,
    answer: answerParts.join('\n') || '回到原题重做一遍。',
    explanation: problem.explanation || problem.hint,
    subject: set.subject || set.topic,
    tags: problem.tags?.length ? problem.tags : [set.topic],
  }], 'exercise', `${set.id}:${problem.id}`)
  return items
}

export async function deleteProblemSet(setId: string): Promise<void> {
  await db.problemSets.delete(setId)
  window.dispatchEvent(new CustomEvent('denpa:data-changed', { detail: { table: 'problemSets' } }))
}
