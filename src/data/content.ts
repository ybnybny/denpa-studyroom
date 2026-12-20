// 自习室：界面文案与激励数据。保持具体、简短，不写角色扮演和装饰性句子。

export interface LevelDef {
  level: number
  title: string
}

export type AchievementCondition =
  | 'first_task'
  | 'tasks_10'
  | 'streak_3'
  | 'streak_7'
  | 'focus_first'
  | 'focus_300'
  | 'note_first'
  | 'grade_first'
  | 'review_first'
  | 'plan_first'
  | 'exercise_first'
  | 'level_5'
  | 'oj_first'
  | 'chat_30'

export interface AchievementDef {
  id: string
  title: string
  description: string
  condition: AchievementCondition
  icon: string
}

export const LEVELS: LevelDef[] = [
  { level: 1, title: '入门' },
  { level: 2, title: '起步' },
  { level: 3, title: '稳定' },
  { level: 4, title: '熟练' },
  { level: 5, title: '自律' },
  { level: 6, title: '专注' },
  { level: 7, title: '深入' },
  { level: 8, title: '长期' },
  { level: 9, title: '输出' },
  { level: 10, title: '体系' },
  { level: 11, title: '迁移' },
  { level: 12, title: '长期主义' },
]

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'ach-first-task', title: '完成第一项任务', description: '把一项任务做完，并打卡。', condition: 'first_task', icon: 'check' },
  { id: 'ach-ten-tasks', title: '完成 10 项任务', description: '累计完成 10 项任务。', condition: 'tasks_10', icon: 'calendar' },
  { id: 'ach-three-days', title: '连续 3 天', description: '连续 3 天有学习记录。', condition: 'streak_3', icon: 'battery' },
  { id: 'ach-seven-days', title: '连续 7 天', description: '连续 7 天有学习记录。', condition: 'streak_7', icon: 'lamp' },
  { id: 'ach-first-focus', title: '第一次专注', description: '完成一次专注计时。', condition: 'focus_first', icon: 'timer' },
  { id: 'ach-focus-300', title: '专注 300 分钟', description: '累计专注 300 分钟。', condition: 'focus_300', icon: 'radio' },
  { id: 'ach-first-note', title: '第一条笔记', description: '保存第一条笔记。', condition: 'note_first', icon: 'note' },
  { id: 'ach-first-grade', title: '第一次批改', description: '完成第一次作业批改。', condition: 'grade_first', icon: 'compass' },
  { id: 'ach-first-review', title: '第一次复习', description: '完成第一次复习。', condition: 'review_first', icon: 'repeat' },
  { id: 'ach-first-plan', title: '第一份学习规划', description: '生成第一份学习规划。', condition: 'plan_first', icon: 'map' },
  { id: 'ach-first-exercise', title: '第一道练习题', description: '完成第一道练习题。', condition: 'exercise_first', icon: 'seed' },
  { id: 'ach-level-5', title: '升到 5 级', description: '经验值达到 5 级。', condition: 'level_5', icon: 'star' },
  { id: 'ach-first-oj', title: '通过第一道 OJ 题', description: '在习题里标记完成一道 OJ 题。', condition: 'oj_first', icon: 'trophy' },
  { id: 'ach-chat-30', title: '累计问过 30 个问题', description: '和 AI 累计对话 30 条。', condition: 'chat_30', icon: 'message' },
]

export const DAILY_QUESTS = [
  { id: 'task', title: '完成 1 项任务', target: 1 },
  { id: 'focus', title: '专注 25 分钟', target: 25 },
  { id: 'output', title: '提问、复习或写笔记 1 次', target: 1 },
] as const

export const MODE_META = {
  guide: {
    name: '引导',
    description: '一次问一步，把思路找出来。',
  },
  direct: {
    name: '直接',
    description: '先给结论和步骤。',
  },
  grade: {
    name: '批改',
    description: '上传作业，逐题批改。',
  },
} as const

export const STATES = {
  home: {
    noTasks: {
      title: '今天还没有任务',
      text: '',
      action: '添加任务',
    },
    noPlan: {
      title: '还没有学习规划',
      text: '',
      action: '排一个',
    },
  },
  chat: {
    empty: {
      title: '开始对话',
      text: '',
    },
    placeholder: '输入问题',
  },
  notes: {
    empty: {
      title: '还没有笔记',
      text: '',
      action: '去答疑',
    },
  },
  review: {
    empty: {
      title: '今天没有要复习的内容',
      text: '',
      action: '生成复习题',
    },
  },
  exercises: {
    empty: {
      title: '还没有习题',
      text: '',
      action: '出题',
    },
  },
  skills: {
    empty: {
      title: '还没有技能记录',
      text: '',
      action: '扫描当前进度',
    },
  },
  translation: {
    empty: {
      title: '还没有译文',
      text: '',
      action: '',
    },
  },
  archivedChat: {
    empty: {
      title: '没有归档的对话',
      text: '',
    },
  },
  chatList: {
    empty: {
      title: '还没有对话',
      text: '',
      action: '新对话',
    },
  },
  plan: {
    empty: {
      title: '还没有学习规划',
      text: '',
      action: '排一个',
    },
  },
  schedule: {
    empty: {
      title: '这天没有安排',
      text: '',
      action: '添加日程',
    },
  },
  errors: {
    invalidKey: {
      title: '密钥无效',
      text: '检查一下是否复制完整，或者换一把密钥。',
      action: '重新填写',
    },
    network: {
      title: '网络连接失败',
      text: '检查网络后重试。',
      action: '重试',
    },
    quota: {
      title: '额度不足',
      text: 'AI 服务返回额度不足。请充值或更换密钥。',
      action: '更换密钥',
    },
    generic: {
      title: '出错了',
      text: '再试一次。',
      action: '重试',
    },
  },
  confirm: {
    archive: {
      title: '归档这段对话？',
      text: '归档后不会出现在对话列表里，可以在“已归档”中找回。',
      confirm: '归档',
      cancel: '取消',
    },
    delete: {
      title: '删除这段对话？',
      text: '删除后无法恢复。',
      confirm: '删除',
      cancel: '取消',
    },
  },
  focus: {
    title: '专注',
    start: '开始',
    pause: '暂停',
    resume: '继续',
    break: '休息 5 分钟',
    breakTitle: '休息',
    breakEnd: '休息结束',
    backToFocus: '继续专注',
    wandering: '走神了',
    endEarly: '提前结束',
    endEarlyConfirm: {
      title: '提前结束专注？',
      text: '已专注的时间会保留。',
      confirm: '结束',
      cancel: '继续',
    },
  },
  checkin: {
    prompt: '这项任务完成得怎么样？',
    done: '完成',
    half: '完成一半',
    missed: '没做',
    save: '保存',
    saved: '已保存',
  },
  reasons: {
    prompt: '原因（可选）',
    options: [
      { id: 'too_hard', label: '太难' },
      { id: 'too_much', label: '太多' },
      { id: 'no_time', label: '没时间' },
      { id: 'distracted', label: '走神' },
      { id: 'unwilling', label: '不想做' },
      { id: 'other', label: '其他' },
    ],
    otherPlaceholder: '补充说明',
  },
  difficulty: {
    label: '难度',
    hint: '',
    options: [
      { value: 1, label: '很轻松' },
      { value: 2, label: '还行' },
      { value: 3, label: '有点吃力' },
      { value: 4, label: '很吃力' },
      { value: 5, label: '几乎做不动' },
    ],
  },
  acceptance: {
    label: '验收标准',
    hint: '做到什么算完成。',
    placeholder: '例：合上书，能说出这一节的三条结论。',
  },
  daily: {
    questTitle: '每日目标',
    claimButton: '领取 +20 经验',
    claimedState: '今日已领取',
    allDoneLine: '三项都完成了，可以领取奖励。',
    allDoneClaimedLine: '今日目标已完成。',
  },
} as const

export const REASONS = STATES.reasons.options
export const DIFFICULTY_LABELS: Record<number, string> = Object.fromEntries(
  STATES.difficulty.options.map((o) => [o.value, o.label]),
)

export const OJ_LIST = [
  { id: 'luogu', name: '洛谷', home: 'https://www.luogu.com.cn/' },
  { id: 'codeforces', name: 'Codeforces', home: 'https://codeforces.com/' },
  { id: 'atcoder', name: 'AtCoder', home: 'https://atcoder.jp/' },
  { id: 'acwing', name: 'AcWing', home: 'https://www.acwing.com/' },
  { id: 'leetcode', name: 'LeetCode 中文', home: 'https://leetcode.cn/' },
  { id: 'nowcoder', name: '牛客', home: 'https://www.nowcoder.com/' },
  { id: 'loj', name: 'LibreOJ', home: 'https://loj.ac/' },
] as const

export interface ResourceLink {
  title: string
  url: string
  type: string
  note: string
}

// 供规划生成参考的稳定入口。只作为教材/文档来源，不在页面里单独罗列。
export const CANONICAL_RESOURCES: ResourceLink[] = [
  { title: 'cppreference 中文', url: 'https://zh.cppreference.com/w/%E9%A6%96%E9%A1%B5', type: '文档', note: 'C/C++ 语言与标准库参考。' },
  { title: 'OI Wiki', url: 'https://oi-wiki.org/', type: '教程', note: '算法与竞赛知识整理。' },
  { title: 'CS61A 中文教材 Composing Programs', url: 'https://composingprograms.netlify.app/', type: '教材', note: '程序抽象与递归的入门教材。' },
  { title: 'CP-Algorithms', url: 'https://cp-algorithms.com/', type: '教程', note: '英文算法资料，图和数论较完整。' },
  { title: 'VisuAlgo', url: 'https://visualgo.net/zh', type: '可视化', note: '数据结构操作可视化。' },
  { title: 'Python 官方文档（中文）', url: 'https://docs.python.org/zh-cn/3/', type: '文档', note: 'Python 语言和标准库参考。' },
  { title: 'MDN Web Docs（中文）', url: 'https://developer.mozilla.org/zh-CN/', type: '文档', note: 'Web 平台与 JavaScript 参考。' },
]
