interface ReferenceTopic {
  title: string
  url: string
  patterns: RegExp[]
  needsCpp?: boolean
}

// 常见“查表就能解决”的主题。AI 忘了给链接时，在回答末尾补一个权威入口。
const TOPICS: ReferenceTopic[] = [
  {
    title: 'C++ 运算符优先级',
    url: 'https://zh.cppreference.com/w/cpp/language/operator_precedence',
    patterns: [
      /运算符.{0,4}优先级|结合性|operator\s*precedence/i,
      /(先算|先执行|先做|顺序|结合).*(==|!=|&&|\|\||<<|>>|\+|\-|\*|\/|%|&|\^|\|)/i,
    ],
    needsCpp: true,
  },
  { title: 'C++ 指针', url: 'https://zh.cppreference.com/w/cpp/language/pointer', patterns: [/指针(?:怎么|的)?(?:用|写|理解|声明|运算)|pointer/i], needsCpp: true },
  { title: 'C++ 引用', url: 'https://zh.cppreference.com/w/cpp/language/reference', patterns: [/引用(?:怎么|的)?(?:用|写|理解|声明|传参)|reference/i], needsCpp: true },
  { title: 'C++ vector', url: 'https://zh.cppreference.com/w/cpp/container/vector', patterns: [/vector/i], needsCpp: true },
  { title: 'C++ map', url: 'https://zh.cppreference.com/w/cpp/container/map', patterns: [/\bmap\b/i, /映射容器/i], needsCpp: true },
  { title: 'C++ string', url: 'https://zh.cppreference.com/w/cpp/string/basic_string', patterns: [/\bstring\b/i, /字符串/i], needsCpp: true },
  { title: 'C++ 输入输出', url: 'https://zh.cppreference.com/w/cpp/io', patterns: [/\b(cin|cout|printf|scanf|iostream)\b/i], needsCpp: true },
  { title: 'C++ 算法库', url: 'https://zh.cppreference.com/w/cpp/algorithm', patterns: [/\b(sort|lower_bound|upper_bound|unique|next_permutation)\b/i], needsCpp: true },
  { title: 'Python 列表', url: 'https://docs.python.org/zh-cn/3/tutorial/introduction.html#lists', patterns: [/列表.*(?:怎么|用|操作|切片)|list.*(?:怎么|用|切片)/i], needsCpp: false },
  { title: 'Python 字典', url: 'https://docs.python.org/zh-cn/3/tutorial/datastructures.html#dictionaries', patterns: [/字典.*(?:怎么|用|操作)|dict.*(?:怎么|用)/i], needsCpp: false },
  { title: 'OI Wiki · 二分', url: 'https://oi-wiki.org/basic/binary/', patterns: [/二分(?:答案|查找)?.*(?:怎么|模板|边界|写法|原理)/], needsCpp: false },
  { title: 'OI Wiki · 排序', url: 'https://oi-wiki.org/basic/sort/', patterns: [/排序.*(?:怎么|模板|原理|复杂度)|(?:快速排序|归并排序|冒泡排序).*(?:怎么|模板|原理)/], needsCpp: false },
]

export function referenceFooterFor(userText: string, reply: string): string {
  if (!userText.trim()) return ''
  const cpp = /c\+\+|cpp|c语言|\.cc|\.cpp/i.test(userText)
  for (const topic of TOPICS) {
    if (topic.needsCpp && !cpp) continue
    if (!topic.patterns.some((pattern) => pattern.test(userText))) continue
    if (reply.includes(topic.url)) return ''
    return `\n\n参考：${topic.title} ${topic.url}`
  }
  return ''
}
