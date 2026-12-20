# 自习室

一个安静、直接、能陪你高强度学习的 AI 自学工具。蓝灰配色，直角界面，手机优先，可装到桌面。

**在线地址：** https://ybnybny.github.io/denpa-studyroom/

## 能做什么

- **答疑**：引导 / 直接 / 批改三种模式。查表、查文档类问题优先给 cppreference、OI Wiki、教材等原始链接，不先长篇复述。
- **批改作业**：上传作业照片，逐题看对错、指出第一个错在哪，错题自动进复习。
- **日程**：手动添加，或直接在对话里说“把周三的课挪到周四 19:00”。修改可撤销。
- **学习规划**：给目标、周期和每天时长；优先找教材和公开资料，排出每天可打卡的任务与验收标准。
- **自动调整计划**：打卡完成一半/没做/难度 ≥ 4 时，自动调整明天及以后的任务，可撤销。
- **出题**：AI 自编，或从洛谷 / Codeforces / AtCoder / AcWing 等 OJ 找真题。
- **复习**：基于错题、薄弱标签、半途而废的任务自动生成复习卡，按间隔重复安排。
- **笔记**：聊够三轮自动整理；按“像人讲清楚”的方式写，不用模板栏目标题，少用 Markdown。
- **对话分支**：在回复里选一段话，开一条分支只问这一段。
- **翻译**：文本、PDF、DOCX、TXT、MD、图片；自然译文 / 双语对照 / 通俗讲解。
- **技能栈**：根据任务、笔记、打卡、批改和复习记录扫描当前技能与探索方向。
- **专注**：25 / 50 / 90 分钟或只做 2 分钟；走神可重新计时；可选白噪音。
- **激励**：每日目标、经验、等级、连续天数、成就。只保留具体反馈，不做角色扮演。
- **记忆**：只记录你明确说“记住/以后……”的长期偏好；可在「我的」删除。
- **同步**：手机和电脑用同一个同步码；数据压缩后加密存进你 GitHub 账号的私有 Gist，GitHub 只能看到密文。需要一枚只允许 Gists 读写的 Fine-grained token。
- **数据备份**：导出 / 导入 JSON；密钥和同步码不写进备份。
- **历史上的今天**：每天一次联网整理，缓存当天内容；不再显示随机电台台词。

## 直接用

打开上面地址。第一次只需要填 DeepSeek API Key（或打开带 `#key=` 的接通链接/二维码，会自动写入并清掉地址里的密钥）。

手机安装：浏览器菜单 → 添加到主屏幕 / 安装应用。iPhone：分享 → 添加到主屏幕。

### 手机和电脑同步

1. 打开 [GitHub Fine-grained token 创建页](https://github.com/settings/personal-access-tokens/new)，建一枚只给 **Gists: Read and write** 权限的 token；Repository access 选 Public repositories 即可，不需要任何仓库写权限。
2. 在电脑打开「我的 → 同步 → 开启同步」，粘贴 `github_pat_` 开头的 token，点创建。
3. 复制生成的同步码（`gh1|...`）。同步码里有 Gist ID、加密密钥和这枚 token，等同于密码。
4. 在手机打开同一个网址，进入「我的 → 同步 → 输入同步码」，粘贴同步码并连接。**首次连接会用云端数据覆盖手机当前数据**。
5. 之后本机改动会自动上传；另一台设备打开页面，或页面保持可见时约每 15 秒会自动拉取更新，不需要两边手动点同步。
6. 两台设备同时改同一份数据时会提示冲突，需要选择“上传本机”或“从云端恢复”；不会自动合并。同步码不要外传。

同步只是可选功能；不开启时数据只在本机。

## 数据与隐私

- 对话、日程、任务、规划、笔记、复习卡、专注记录存在当前浏览器（IndexedDB）。
- 聊天内容和图片会发给 DeepSeek 用于生成回答；Key 只保存在当前设备浏览器里。
- 开启同步后，数据在浏览器内压缩、用同步码加密，再存进你 GitHub 账号的私有 Gist。Gist 里只有密文和加密后的分块。
- 备份文件不包含 API Key、同步码和同步令牌。
- 清空浏览器站点数据会丢失本机记录；请先导出备份。
- 换手机：旧设备「我的 → 数据与备份 → 导出备份」，新设备导入；或使用同步码。

## 内容说明

- 查表/查文档类问题会直接给权威页面。常用入口：cppreference 中文、OI Wiki、CS61A 中文教材、CP-Algorithms、Python 中文文档、MDN。
- 规划里的资料优先教材、官方文档和课程主页；找不到稳定链接时只给书名/章节，不编 URL。
- 笔记不使用“一句话 / 它在说什么 / 怎么用”这类固定栏目；只写这段对话真正讲清楚的内容。
- 不再提供独立的“找资料”页面和“常去的地方”预设；需要资料时在对话里直接问，或让规划按目标找教材。
- 历史上的今天由 AI 联网整理，来源链接是百度搜索；AI 内容可能出错，关键事实请自行核对。

## 本地开发

环境：Node.js 20+。

```bash
npm install
npm run dev       # http://localhost:5173
npm run typecheck
npm run build     # dist/ + PWA service worker
npm run preview   # 预览生产构建
```

部署：`dist/` 复制到 `docs/`，保留 `docs/.nojekyll`，推送后把 GitHub Pages 设为 `main /docs`。

## 结构

- React 19 + TypeScript + Vite 8 + React Router（HashRouter）
- Dexie / IndexedDB；无后端、无账号、无遥测
- DeepSeek Anthropic-compatible Messages API（SSE 流式、工具调用、视觉、联网搜索）
- KaTeX + remark-math / rehype-katex；rehype-highlight
- pdfjs-dist（PDF）+ mammoth（DOCX）+ Canvas 图片压缩
- WebCrypto AES-GCM + PBKDF2 + CompressionStream；GitHub Gist 加密同步
- vite-plugin-pwa

```
src/
  app/          AppProvider（设置、toast、打卡、自动调整）
  components/   按钮、表单、Markdown、任务卡、批改卡、聊天组件
  data/         等级、成就、每日目标、OJ、参考入口
  lib/
    ai.ts        消息 API、流式解析、结构化工具调用、联网搜索
    actions.ts   日程 / 任务 / 笔记 / 复习卡 / 撤销
    chat.ts      对话、分支、工具循环、自动笔记
    plans.ts     排课、续排、自动调整、撤销
    exercises.ts AI 出题、OJ 检索
    notes.ts     批改、笔记、复习卡、技能扫描、今日任务
    review.ts    间隔重复
    translate.ts 文本 / 文档 / 图片翻译
    progression.ts 经验、等级、成就、每日目标
    sync.ts      GitHub Gist 加密同步
    today.ts     历史上的今天
    references.ts 常见查表主题的权威链接兜底
    prompts.ts   全部提示词与说话规则
  pages/        各页面
```

## 设计原则

- 大标题说清的事，不再补一句废话。
- 不扮演角色，不喊口号，不卖萌，不抒情。
- 能查教材就先去教材；能直接给链接就不长篇解释。
- 奖励具体：经验、等级、连续天数、成就，不写小作文。
- 改日程、改任务、调计划都可撤销。
- 手机和电脑各自可用；需要时再开同步。
