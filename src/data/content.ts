// Original copy for 电波自习室. All characters and lines here are original.
// Tone: quiet end-of-the-world radio, dry warmth, no corporate cheerleading.

export type Speaker = '小灯' | '蘑菇' | '电台'

export interface DailyLine {
  id: string
  speaker: Speaker
  text: string
}

export interface SupplyItem {
  id: string
  name: string
  flavor: string
  icon: string
}

export interface LevelDef {
  level: number
  title: string
  line: string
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
  line: string
  icon: string
}

export const DAILY_LINES: DailyLine[] = [
  { id: 'd01', speaker: '电台', text: '本台预报：今天局部有沙沙声，傍晚转安静。' },
  { id: 'd02', speaker: '小灯', text: '灯开了。桌上那罐咖啡，先喝一口再开始。' },
  { id: 'd03', speaker: '蘑菇', text: '昨晚的雨很好听。我长高了两毫米，没人发现。' },
  { id: 'd04', speaker: '电台', text: '公交站牌还在，时刻表已经没人更新了。等不到车，也可以坐一会儿。' },
  { id: 'd05', speaker: '小灯', text: '电池还有三格。省着用，够撑到今天结束。' },
  { id: 'd06', speaker: '蘑菇', text: '你担心的事，有一半不会发生。剩下一半，先写下来。' },
  { id: 'd07', speaker: '电台', text: '插播一条路况：前面的路在修，得多绕十分钟。多绕就多绕。' },
  { id: 'd08', speaker: '小灯', text: '任务不用一次做完。先点开第一个，把标题读一遍也算开始。' },
  { id: 'd09', speaker: '蘑菇', text: '地图上有一块空白。可能是没画，也可能真的什么都没有。' },
  { id: 'd10', speaker: '电台', text: '储物架第三层还有一罐午餐肉。今天开它，别留到过期。' },
  { id: 'd11', speaker: '小灯', text: '收音机说今晚有雨。它每说一次，就准一次。' },
  { id: 'd12', speaker: '蘑菇', text: '今天不想学，就先坐五分钟。五分钟不学，也只是坐了五分钟。' },
  { id: 'd13', speaker: '电台', text: '这里没有广告。硬要播的话，只有一句：该做的那件小事，还在列表里。' },
  { id: 'd14', speaker: '小灯', text: '把台灯往左挪一点，影子别挡着字。' },
  { id: 'd15', speaker: '蘑菇', text: '旧磁带翻个面。今天换一种声音陪自己。' },
  { id: 'd16', speaker: '电台', text: '信号弱的时候，不用喊。把频率调准，就听清了。' },
  { id: 'd17', speaker: '小灯', text: '做完一项就打勾。勾是给今天留的收据。' },
  { id: 'd18', speaker: '蘑菇', text: '一罐咖啡撑不到天亮，但能撑到这道题做完。' },
  { id: 'd19', speaker: '电台', text: '末班车八点四十。你还有时间做完手上这一页，慢慢收拾。' },
  { id: 'd20', speaker: '小灯', text: '灯下只有你一个人。这样挺好，没人催，也没人看。' },
  { id: 'd21', speaker: '蘑菇', text: '你昨天没做完的，今天还在原地。它没生气。' },
  { id: 'd22', speaker: '电台', text: '风把天线吹歪了。今天的节目会小一点声，但还在。' },
  { id: 'd23', speaker: '小灯', text: '把手机扣过去。台灯这边亮着呢。' },
  { id: 'd24', speaker: '蘑菇', text: '只做了一半，就老实选“只做了一半”。今天不骗自己，明天好接着做。' },
  { id: 'd25', speaker: '电台', text: '午夜频道开启。这个时间还醒着的人，信号都很好。' },
  { id: 'd26', speaker: '小灯', text: '速溶咖啡一杯，笔记一页，台灯一盏。今晚就按这个来。' },
  { id: 'd27', speaker: '蘑菇', text: '雨停了。外面很安静，安静得像刚做完一项任务。' },
  { id: 'd28', speaker: '电台', text: '地图我没看懂，但大致方向是往前。差不多就够了。' },
  { id: 'd29', speaker: '小灯', text: '不想开始的话，先把书翻到要学的那页。翻开了再说。' },
  { id: 'd30', speaker: '蘑菇', text: '你比昨天多会了一点点。真的只有一点点，但昨天不会。' },
  { id: 'd31', speaker: '电台', text: '广播里在播一首没听过的歌。可能是串台了，先听完再说。' },
  { id: 'd32', speaker: '小灯', text: '灯管闪了一下，又稳住了。你也可以这样。' },
  { id: 'd33', speaker: '蘑菇', text: '外面没有人在等你交卷。所以慢一点，不扣分。' },
  { id: 'd34', speaker: '电台', text: '今天的新闻：灯还亮着，罐头还有剩，你还在。都算好消息。' },
  { id: 'd35', speaker: '小灯', text: '点一下开始。剩下的事交给时间，它今天不赶路。' },
  { id: 'd36', speaker: '蘑菇', text: '睡觉也算任务的一部分。灯关掉，明天继续。' },
]

export const SUPPLY_ITEMS: SupplyItem[] = [
  { id: 's01', name: '半罐咖啡', flavor: '拉环响了一声。里面还剩半罐，凉的，但没坏。', icon: 'coffee' },
  { id: 's02', name: '午餐肉罐头', flavor: '标签被雨泡皱了，日期停在很久以前。别细想，还能吃。', icon: 'can' },
  { id: 's03', name: '压缩饼干', flavor: '硬得像块砖，泡水能撑一顿。别问是什么味的，能吃。', icon: 'cookie' },
  { id: 's04', name: '手绘地图', flavor: '画到一半就停了。空白处有一行小字：下次再探。', icon: 'map' },
  { id: 's05', name: '旧磁带', flavor: '标签上只写了“好听”。另一面到底录了什么，没人知道。', icon: 'cassette' },
  { id: 's06', name: '玻璃弹珠', flavor: '里面有一道蓝色螺旋。对着灯看，像一小截银河。', icon: 'marble' },
  { id: 's07', name: '两节五号电池', flavor: '一节有电，一节不知道。先都收着，总能凑出一格。', icon: 'battery' },
  { id: 's08', name: '便利贴', flavor: '贴在冰箱上，字迹晕开了。只剩一句：记得关灯。', icon: 'note' },
  { id: 's09', name: '雨后蘑菇', flavor: '从墙缝里探出来。你盯着它看，它好像也在看你。', icon: 'mushroom' },
  { id: 's10', name: '备用灯泡', flavor: '不知道还能亮多久。收着吧，总有一盏灯先坏。', icon: 'lamp' },
  { id: 's11', name: '公交票根', flavor: '日期已经看不清，终点站还在。可惜那趟车早就不开了。', icon: 'ticket' },
  { id: 's12', name: '小夜灯', flavor: '插上电，发出很弱的黄光。够看清泡面里的调料包。', icon: 'bulb' },
  { id: 's13', name: '水果硬糖', flavor: '在口袋里化了又硬了，和糖纸粘成一坨。砸开还能吃。', icon: 'candy' },
  { id: 's14', name: '黄铜小铃', flavor: '摇一下，整条街都听得见。附近就这一家还在营业。', icon: 'bell' },
  { id: 's15', name: '旧围巾', flavor: '洗过很多次，起了球，但还暖和。是谁的不重要。', icon: 'scarf' },
  { id: 's16', name: '荧光星星贴纸', flavor: '贴在天花板上。关了灯，它们不亮，但你知道它们在哪。', icon: 'star' },
  { id: 's17', name: '玻璃汽水瓶', flavor: '瓶里灌了半瓶雨水。不喝，摆着，假装是汽水。', icon: 'bottle' },
  { id: 's18', name: '旧日历', flavor: '停在某个星期三。不撕了，就当今天也是星期三。', icon: 'calendar' },
  { id: 's19', name: '灯塔明信片', flavor: '正面是座灯塔。背面写着“这边也下雨”，没有署名。', icon: 'lighthouse' },
  { id: 's20', name: '空白明信片', flavor: '正面是一片没去过的海。背面空着，等哪天有话想说。', icon: 'postcard' },
  { id: 's21', name: '小收音机', flavor: '只能收到一个台，还老串台。串台那几秒，就当换节目。', icon: 'radio' },
  { id: 's22', name: '折叠伞', flavor: '骨架歪了一根。撑开的时候，像一朵不太圆的花。', icon: 'umbrella' },
  { id: 's23', name: '没编号的钥匙', flavor: '试遍了这栋楼的门，一把都不对。留着，万一锁在别处。', icon: 'key' },
  { id: 's24', name: '一包种子', flavor: '包装上画着向日葵。种不种得出来，看天气，也看它自己。', icon: 'seed' },
]

export const SUPPLY_OPEN_LINES = [
  '纸箱被雨泡软了。拆的时候轻一点。',
  '地球Online 发补给了。没什么值钱的，但都还能用。',
  '盒子里装的是别人落下的东西。现在归你了。',
  '拆开前摇一摇。没有声音，应该没碎。',
]

export const LEVELS: LevelDef[] = [
  { level: 1, title: '刚通电', line: '灯亮了一下，先从一件小事开始。' },
  { level: 2, title: '找台中', line: '沙沙声里，好像有个频道在响。' },
  { level: 3, title: '有回音', line: '你完成的小事，开始有回音了。' },
  { level: 4, title: '固定频率', line: '不用每次都重新调台了。' },
  { level: 5, title: '深夜电台', line: '这个点还亮着灯的人，不止你一个。' },
  { level: 6, title: '长波台', line: '信号不强，但能走很远。' },
  { level: 7, title: '中继塔', line: '你开始替明天的自己留信号。' },
  { level: 8, title: '守夜人', line: '世界安静下来，你还在。' },
  { level: 9, title: '雨夜频道', line: '雨声盖不住你的频率。' },
  { level: 10, title: '转播站', line: '撑不住的时候，这里替你转接一下。' },
  { level: 11, title: '灯塔频率', line: '远的地方，也有人看见这盏灯。' },
  { level: 12, title: '电波本身', line: '你已经不太需要这间屋子了，但它还是亮着。' },
]

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'ach-first-task', title: '第一件小事', description: '把一件任务做完，并打上勾。', condition: 'first_task', line: '第一件做完了。灯没白开。', icon: 'bulb' },
  { id: 'ach-ten-tasks', title: '十件小事', description: '累计完成 10 件任务。', condition: 'tasks_10', line: '十件了。手比脑子先习惯了。', icon: 'calendar' },
  { id: 'ach-three-days', title: '连着三天', description: '连续 3 天来这儿做点事。', condition: 'streak_3', line: '连着三天。门轴都让你转顺了。', icon: 'battery' },
  { id: 'ach-seven-days', title: '一整周', description: '连续 7 天来这儿做点事。', condition: 'streak_7', line: '整整七天。灯可以交给你看了。', icon: 'lamp' },
  { id: 'ach-first-focus', title: '第一次坐住', description: '完成第一次专注。', condition: 'focus_first', line: '坐住了。下次可以再坐久一点。', icon: 'cassette' },
  { id: 'ach-focus-300', title: '三百分钟', description: '专注时长攒到 300 分钟。', condition: 'focus_300', line: '三百分钟，够看一部电影了。你用来做了别的。', icon: 'radio' },
  { id: 'ach-first-note', title: '第一条笔记', description: '写下第一条笔记。', condition: 'note_first', line: '写下了。以后忘了，就回来翻它。', icon: 'postcard' },
  { id: 'ach-first-grade', title: '第一份作业', description: '用判作业模式看完第一份作业。', condition: 'grade_first', line: '第一份判完了。错题现在有名字了。', icon: 'compass' },
  { id: 'ach-first-review', title: '回头看一眼', description: '完成第一次复习。', condition: 'review_first', line: '回头看了一眼。记住的东西，才算你的。', icon: 'ticket' },
  { id: 'ach-first-plan', title: '排了张表', description: '排出第一份学习计划。', condition: 'plan_first', line: '第一张计划排好了。做不做另说，先贴墙上。', icon: 'map' },
  { id: 'ach-first-exercise', title: '第一道练习', description: '完成第一次练习。', condition: 'exercise_first', line: '第一道练习做完了。对错先放一边，你动笔了。', icon: 'seed' },
  { id: 'ach-level-5', title: '升到五级', description: '电波值攒到 5 级。', condition: 'level_5', line: '五级了。这台子越来越像你的了。', icon: 'lighthouse' },
  { id: 'ach-first-oj', title: '第一道题过了', description: '在线判题里通过第一道题。', condition: 'oj_first', line: '第一道过了。从今天起，报错只是报错。', icon: 'star' },
  { id: 'ach-chat-30', title: '三十句话', description: '和它累计聊满 30 句话。', condition: 'chat_30', line: '三十句聊完了。这间屋子开始认得你的声音。', icon: 'bottle' },
]

export const DAILY_QUESTS = [
  { id: 'task', title: '把一件事做完', description: '至少打一个勾。再小的事也算。', target: 1 },
  { id: 'focus', title: '坐够二十五分钟', description: '开专注，累计满 25 分钟。走神了再回来就行。', target: 25 },
  { id: 'output', title: '留下点东西', description: '问一个问题、做一次复习、写一条笔记，任选一件。', target: 1 },
] as const

export const CHALLENGE_LINES = [
  '把最难的那项排在第一个做。做完再喝那罐咖啡。',
  '关掉通知，连续坐 45 分钟。腿麻了再起来。',
  '挑一道错题，讲给自己听。讲不顺的地方，就是没懂的地方。',
]

export const HINTS = [
  '选中回复里的一段话，可以开一条支线。',
  '图片可以直接粘贴到输入框，不用先存成文件。',
  '说一句“把周三的课挪到周四”，日程会自己改。',
  '专注时走神了，按一下“走神了”重新计时，不用从头再来。',
  '做不完就选“只做了一半”。半件也算一件，不用装全勤。',
  '判作业时把步骤也拍进去，它看的是过程，不只是答案。',
  '复习别攒着。每天做一点，比周末补一堆好受。',
  '归档的对话不会删，在“已归档”里随时能翻出来。',
]

export interface VoiceLine {
  speaker: Speaker
  text: string
}

export const VOICE: Record<'focus' | 'return' | 'break' | 'loading' | 'notes' | 'reading', VoiceLine[]> = {
  focus: [
    { speaker: '小灯', text: '灯调好了。你只管看眼前这一页。' },
    { speaker: '蘑菇', text: '我听着雨。你只管坐，别的我来记。' },
    { speaker: '小灯', text: '开始吧。这几分钟归你，别的先排队。' },
    { speaker: '蘑菇', text: '通知关掉吧。真有急事，会有人来敲门的。' },
    { speaker: '蘑菇', text: '我数雨点，你做你的。各忙各的。' },
  ],
  return: [
    { speaker: '小灯', text: '回来了。灯还亮着，接着看。' },
    { speaker: '蘑菇', text: '走神不算事故。回来就算继续。' },
    { speaker: '小灯', text: '刚才去哪了？不用解释，坐稳就行。' },
    { speaker: '蘑菇', text: '脑子里下雨了也没关系。雨停了再翻页。' },
    { speaker: '小灯', text: '这一页再扫一遍。刚才那几分钟，就当没发生过。' },
  ],
  break: [
    { speaker: '小灯', text: '歇会儿。灯我留着，不灭。' },
    { speaker: '蘑菇', text: '去看看窗外。雨可能停了，也可能还在下。' },
    { speaker: '小灯', text: '喝口水。别把休息也坐成学习。' },
    { speaker: '蘑菇', text: '我替你听一会儿雨。你闭眼歇两分钟。' },
    { speaker: '小灯', text: '休息的时候，不用想下一项任务。' },
  ],
  loading: [
    { speaker: '小灯', text: '稍等。信号正在接通。' },
    { speaker: '蘑菇', text: '沙沙沙……趁这个空，伸个懒腰。' },
    { speaker: '小灯', text: '正在加载。你不用一直盯着它看。' },
    { speaker: '蘑菇', text: '页面在转圈。我陪你一起转。' },
    { speaker: '小灯', text: '快好了。灯没闪，说明问题不大。' },
  ],
  notes: [
    { speaker: '小灯', text: '写吧。写下来的东西，不会像信号一样跑掉。' },
    { speaker: '蘑菇', text: '笔记不用好看。以后能认出自己写了什么就行。' },
    { speaker: '小灯', text: '一条一条来。灯下写字，字会稳一点。' },
    { speaker: '蘑菇', text: '写不下去就写一句：这里没懂。这也是一条笔记。' },
    { speaker: '小灯', text: '存好了。以后翻到这条，别嫌当时的自己啰嗦。' },
  ],
  reading: [
    { speaker: '小灯', text: '慢慢读。灯不催你。' },
    { speaker: '蘑菇', text: '读到不懂的地方就停一下。不是每句话都要马上懂。' },
    { speaker: '小灯', text: '字多的段落，先读第一句和最后一句。' },
    { speaker: '蘑菇', text: '读出声也行。这里只有我和灯，不收费。' },
    { speaker: '小灯', text: '读完这一页就歇。今天没白坐。' },
  ],
}

export const ONBOARDING = {
  welcome: {
    kicker: '深夜频道 · 调频中',
    title: '电波自习室',
    tagline: '今天也接收一点点。',
    lines: [
      '一间很小的自习室。灯亮着，收音机只有沙沙声。',
      '小灯看时间，蘑菇听雨。',
      '你负责学一点。学完，灯替你关。',
    ],
    start: '开灯',
    startHintWithKey: '接下来选两件事，大概半分钟。',
    startHintNoKey: '接下来填一个密钥，大概两分钟。',
    note: '不用注册，也不用登录。记录就在这台设备上。',
  },
  apiKey: {
    title: '接通电源',
    subtitle: '回你消息的 AI 需要一个密钥。设置一次，以后不用再管。',
    reassure: '不用懂原理，照着这三步做就行。',
    steps: [
      '去申请 AI 服务的网站，复制那串密钥。一般是一长串字母和数字。',
      '把它粘贴到下面的框里，点“接通电源”。',
      '看到“已接通”就好了。',
    ],
    placeholder: '把密钥粘贴到这里',
    connect: '接通电源',
    connecting: '正在接通……',
    connected: '已接通',
    privacy: '密钥只存在这台设备上，只用来跟 AI 服务通话，不会被发到别处。',
    dataNote: '你发的聊天内容会交给 AI 服务，用来生成回答。',
    security: '密钥等于密码。别发给别人，也别贴到群里。',
    help: '找不到密钥：回到申请 AI 服务的网站，找“API 密钥”或“API Key”这一项。',
  },
  interests: {
    title: '平时都在学什么？',
    subtitle: '可以多选。选错了也没关系，之后在设置里能改。',
    hint: '只是拿来排任务、挑练习，不会把你锁死。',
    next: '下一步',
    customPlaceholder: '还想学什么？比如：算法、galgame 写作、哲学阅读……',
  },
  minutes: {
    title: '一天大概能坐多久？',
    subtitle: '按普通的一天算，不按“明天开始努力”的那天算。',
    hint: '选少了不丢人。排太满，第二天就不想来了。',
    next: '下一步',
  },
  ready: {
    title: '灯亮了',
    text: '桌面收拾好了。先做一件小事，别急着把明天排满。',
    button: '进自习室',
  },
  back: '上一步',
}

export const DEFAULT_INTEREST_OPTIONS = [
  '数学',
  '计算机',
  '算法与 OJ',
  '英语',
  'galgame 写作',
  '歌词',
  '音乐',
  '哲学阅读',
  '考试冲刺',
  '背诵与记忆',
  '阅读与写作',
]

export const DAILY_MINUTES_OPTIONS = [
  { value: 60, label: '1 小时', detail: '先热个机' },
  { value: 120, label: '2 小时', detail: '能正经学一阵' },
  { value: 180, label: '3 小时', detail: '进入状态' },
  { value: 240, label: '4 小时', detail: '高强度' },
  { value: 360, label: '6 小时', detail: '今天住这儿了' },
]

export const MODE_META = {
  guide: {
    name: '带着想',
    description: '不直接给答案。先问你几个问题，把思路一点点找出来。',
  },
  direct: {
    name: '直接讲',
    description: '把结论和关键步骤直接给你。赶时间、完全没头绪时用。',
  },
  grade: {
    name: '判作业',
    description: '把写的或拍的作业发上来。它看步骤，指出第一个错在哪。',
  },
} as const

export const STATES = {
  home: {
    noTasks: {
      title: '今天还没有任务',
      text: '先写一件小事。小到今天做完不费劲的那种。',
      action: '写一件',
    },
    noPlan: {
      title: '还没有计划',
      text: '不用排得很满。先写下这周想弄懂的一件事，再拆成几步。',
      action: '排一个',
    },
    noSchedule: {
      title: '日程表空着',
      text: '有课、有考试、有固定安排，说一句就能记进去。',
      action: '加一项',
    },
  },
  chat: {
    empty: {
      title: '频道开着',
      text: '把卡住的地方发过来。半句话、一张图、一句“完全不会”，都行。',
    },
    placeholder: '先说卡在哪。一句话也行。',
    modeLabel: '这次想怎么聊',
    modeHint: '不知道选哪个？先选“带着想”。',
  },
  notes: {
    empty: {
      title: '还没有笔记',
      text: '不用写完整。写一句今天知道了什么，就算一条。',
      action: '写一条',
    },
  },
  review: {
    empty: {
      title: '今天没有要复习的',
      text: '到期的内容会在这里排队。现在可以去学点新的，或者歇着。',
      action: '去学新的',
    },
  },
  exercises: {
    empty: {
      title: '还没有练习',
      text: '刚学完一节，可以在这里出几道题。做错也算进度。',
      action: '出几道题',
    },
  },
  skills: {
    empty: {
      title: '技能栏还空着',
      text: '学会的东西会在这里排成一列。先去学一样，它会自己长出来。',
      action: '去学一样',
    },
  },
  translation: {
    empty: {
      title: '还没有译文',
      text: '把要翻译的句子贴进来。中译英、英译中都可以。',
      action: '贴一句',
    },
  },
  resources: {
    empty: {
      title: '资源库是空的',
      text: '输入一个主题，我去网上翻翻有没有值得看的资料或题单。',
      action: '找资料',
    },
  },
  archivedChat: {
    empty: {
      title: '没有归档的对话',
      text: '不想删、又不想看见的对话，可以归档到这里。它们还在，只是不吵你。',
    },
  },
  chatList: {
    empty: {
      title: '还没有对话',
      text: '问一个具体的问题，比问“我该怎么学”更快。',
      action: '开一个频道',
    },
  },
  plan: {
    empty: {
      title: '还没有计划',
      text: '给我一个目标、每天的时间和周期，我来排。',
      action: '排一个',
    },
  },
  schedule: {
    empty: {
      title: '这天没有安排',
      text: '可以加一条日程，或者让电台根据规划排任务。',
      action: '加一条',
    },
  },
  errors: {
    invalidKey: {
      title: '密钥没接通',
      text: '这串密钥被退回来了。检查一下有没有少复制或多复制字符，或者换一串。',
      action: '重新填写',
    },
    network: {
      title: '信号断了',
      text: '网络好像不稳。检查一下 Wi-Fi 或流量，再试一次。',
      action: '重试',
    },
    quota: {
      title: '额度用完了',
      text: 'AI 服务那边说额度不够了。去充值，或者换一个新密钥。你写的东西都还在。',
      action: '更换密钥',
    },
    generic: {
      title: '出了点小故障',
      text: '不是你的问题。再试一次；还不行，就过一会儿再来。',
      action: '重试',
    },
  },
  confirm: {
    archive: {
      title: '归档这段对话？',
      text: '归档后，聊天列表里就看不到了。内容还留着，想找的时候能翻到。',
      confirm: '归档',
      cancel: '先留着',
    },
    delete: {
      title: '确定要删？',
      text: '删掉之后找不回来。确定不要了，再按删除。',
      confirm: '删除',
      cancel: '先不删',
    },
  },
  focus: {
    title: '专注',
    start: '开始专注',
    startHint: '选个时长。坐不住就选“只做 2 分钟”，两分钟也算数。',
    pause: '暂停',
    resume: '继续',
    pausedLine: '暂停了。时间停在这儿，你慢慢来。',
    break: '休息一下',
    breakTitle: '休息中',
    breakLine: '离开椅子，走两步。时间到了会叫你。',
    breakEnd: '休息结束',
    backToFocus: '回去接着做',
    wandering: '走神了',
    wanderingReset: '重新计时',
    wanderingLine: '走神了也没事。按一下“重新计时”，把注意力放回这一页。',
    complete: '完成专注',
    completeLine: '坐满了。这一小段，是你自己坐出来的。',
    twoMinutes: '只做 2 分钟',
    twoMinutesLine: '两分钟到了。想停就停，想继续就继续。',
    endEarly: '提前结束',
    endEarlyConfirm: {
      title: '要提前结束？',
      text: '已经坐过的时间会留下，没坐完的就不要了。',
      confirm: '结束',
      cancel: '再坐会儿',
    },
  },
  checkin: {
    prompt: '这一项，今天做到哪一步了？',
    done: '做完了',
    half: '只做了一半',
    missed: '今天没做',
    doneLine: '打勾了。今天多了一件做完的事。',
    halfLine: '一半也算进度。写一句做到哪了，明天接着来。',
    missedLine: '记下来就算数。明天它还在，不会跑。',
    save: '记下来',
    saved: '记好了',
  },
  reasons: {
    prompt: '是哪卡住了？选一个，不选也行。',
    options: [
      { id: 'too_hard', label: '太难' },
      { id: 'too_much', label: '太多' },
      { id: 'no_time', label: '没时间' },
      { id: 'distracted', label: '走神了' },
      { id: 'unwilling', label: '不想做' },
      { id: 'other', label: '其他' },
    ],
    otherPlaceholder: '一句话说说也行。',
  },
  difficulty: {
    label: '难度',
    hint: '按第一感觉选就行。',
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
    hint: '写到什么程度算过关。写具体一点。',
    placeholder: '例：合上书，能说出这一节的三条结论。',
  },
  daily: {
    questTitle: '今日日常',
    questSubtitle: '三件小事。做完就能拆补给。',
    claimButton: '领取补给',
    claimedState: '今天领过了',
    allDoneLine: '三件都做完了。今天的补给可以领了。',
    allDoneClaimedLine: '三件都做完了，补给也领过了。今天可以收工了。',
    supplyBoxTitle: '今日补给',
    supplyBoxLine: '今天的盒子里有一样旧东西。拆开看看。',
    supplyLockedLine: '三件日常做完，盒子就能拆。',
    supplyOpenTitle: '拆补给',
    duplicateLine: '这件你有了。多出来的一份，先替你收着。',
    challengeTitle: '今日挑战',
    challengeHint: '不做也不扣分。想多走一步再做。',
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

export const CANONICAL_RESOURCES: ResourceLink[] = [
  { title: 'cppreference 中文', url: 'https://zh.cppreference.com/w/%E9%A6%96%E9%A1%B5', type: '文档', note: 'C/C++ 标准库和语言特性的查证入口。先查函数签名，再看示例。' },
  { title: 'OI Wiki', url: 'https://oi-wiki.org/', type: '教程', note: '算法与竞赛知识的中文整理。适合查模板和证明思路。' },
  { title: 'CS61A 中文教材 Composing Programs', url: 'https://composingprograms.netlify.app/', type: '教材', note: 'CS61A 配套教材的中文翻译，讲程序抽象和递归很耐心。' },
  { title: 'CP-Algorithms', url: 'https://cp-algorithms.com/', type: '教程', note: '英文算法库，图和数论部分尤其扎实。' },
  { title: 'VisuAlgo', url: 'https://visualgo.net/zh', type: '可视化', note: '把数据结构操作动画化，适合建立直觉。' },
  { title: '洛谷', url: 'https://www.luogu.com.cn/', type: 'OJ', note: '中文题面和题单多。可以从“题单”按专题刷。' },
  { title: 'Codeforces', url: 'https://codeforces.com/', type: 'OJ', note: '英文题，标签和评分清楚。适合按 rating 找题。' },
  { title: 'AtCoder', url: 'https://atcoder.jp/', type: 'OJ', note: '题面干净，ABC 适合入门到进阶。' },
  { title: 'AcWing', url: 'https://www.acwing.com/', type: 'OJ', note: '有算法基础课和题解，中文友好。' },
  { title: 'LeetCode 中文', url: 'https://leetcode.cn/', type: 'OJ', note: '面试向算法题，按标签刷很方便。' },
  { title: '3Blue1Brown 中文', url: 'https://www.bilibili.com/video/BV1ys411472E', type: '视频', note: '线性代数的几何直觉。适合配着教材看。' },
  { title: 'Stanford Encyclopedia of Philosophy', url: 'https://plato.stanford.edu/', type: '百科', note: '哲学概念的可靠入口，英文，适合按词条查。' },
]
