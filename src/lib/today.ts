import { callStructuredTool, searchWeb, type SearchResult, type ToolSpec } from './ai'
import { currentFullDate, todayStr } from './dates'
import { asArray, asRecord, asString, safeUrl } from './validate'
import type { AppSettings } from './types'

export interface TodayEvent {
  year: string
  title: string
  detail: string
  sourceUrl?: string
  sourceTitle?: string
}

const CACHE_KEY = 'studyroom-daypage-v1'

const TODAY_TOOL: ToolSpec = {
  name: 'submit_today_page',
  description: 'Submit 2-3 verifiable historical events that happened on today\'s month/day.',
  input_schema: {
    type: 'object',
    properties: {
      events: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            year: { type: 'string' },
            title: { type: 'string' },
            detail: { type: 'string' },
            sourceUrl: { type: 'string' },
            sourceTitle: { type: 'string' },
          },
          required: ['year', 'title', 'detail'],
        },
      },
    },
    required: ['events'],
  },
}

const TODAY_SYSTEM = `你负责整理“历史上的今天”。只根据给出的搜索结果，挑选 2-3 个发生在今天（月/日）的、可以核验的事件，优先科学、技术、数学、文学、艺术。

规则：
- 每条事件必须有明确的年份和一句具体事实，不写评价和感想。
- 年份、日期和事实必须能从搜索结果中确认；不能确认就不要选。
- sourceUrl 必须原样使用搜索结果里的链接；找不到对应链接就不填。
- title 不超过 18 字；detail 不超过 50 字。
- 不写开场白，不写“今天让我们回顾”。如果搜索结果不足，就少给或不给。
- 调用 submit_today_page 返回 events。`

function parseCached(): { date: string; events: TodayEvent[] } | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { date?: string; events?: TodayEvent[] }
    if (parsed.date && Array.isArray(parsed.events)) return { date: parsed.date, events: parsed.events }
  } catch {
    // 忽略损坏的缓存
  }
  return null
}

export async function getTodayPage(settings: AppSettings): Promise<TodayEvent[]> {
  const date = todayStr()
  const cached = parseCached()
  if (cached?.date === date) return cached.events

  const now = new Date()
  const month = now.getMonth() + 1
  const day = now.getDate()
  const query = `${month}月${day}日 历史上的今天 科学 技术 历史事件`
  const search = await searchWeb(query, settings, { maxUses: 2 })
  const results: SearchResult[] = search.results || []
  if (results.length === 0) return []

  const lines = [
    `今天是 ${currentFullDate()}（${date}）。`,
    `请从下面的搜索结果里，挑出发生在 ${month} 月 ${day} 日的历史事件。`,
    '搜索结果：',
    ...results.slice(0, 10).map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.snippet.slice(0, 400)}`),
  ]

  const result = await callStructuredTool({
    settings,
    system: TODAY_SYSTEM,
    messages: [{ role: 'user', content: [{ type: 'text', text: lines.join('\n') }] }],
    tool: TODAY_TOOL,
    toolName: 'submit_today_page',
    thinking: 'low',
    maxTokens: 2500,
  })
  const obj = asRecord(result.data)
  const events: TodayEvent[] = asArray(obj.events).map((raw) => {
    const item = asRecord(raw)
    return {
      year: asString(item.year).trim().slice(0, 12),
      title: asString(item.title).trim().slice(0, 40),
      detail: asString(item.detail).trim().slice(0, 120),
      sourceUrl: safeUrl(`https://www.baidu.com/s?wd=${encodeURIComponent(`${asString(item.year).trim()}年${month}月${day}日 ${asString(item.title).trim()}`)}`),
      sourceTitle: '百度搜索',
    }
  }).filter((event) => event.year && event.title && event.detail).slice(0, 3)

  if (events.length > 0) {
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify({ date, events }))
    } catch {
      // 忽略存储失败
    }
  }
  return events
}
