import { useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Focus,
  House,
  MessageSquare,
  Moon,
  Settings,
  Sun,
  UserRound,
  Zap,
} from 'lucide-react'
import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { useApp } from '../app/AppContext'
import { db } from '../lib/db'
import { levelInfo, getDailyState } from '../lib/progression'
import { Brand } from './Mascot'
import { IconButton } from './ui'

const NAV = [
  { to: '/', label: '今日', icon: House, match: (p: string) => p === '/' },
  { to: '/chat', label: '答疑', icon: MessageSquare, match: (p: string) => p === '/chat' || p.startsWith('/chat/') },
  { to: '/schedule', label: '日程', icon: CalendarDays, match: (p: string) => p === '/schedule' },
  { to: '/learn', label: '学习', icon: BookOpen, match: (p: string) => ['/learn', '/review', '/exercises', '/notes', '/skills', '/translate', '/plan'].some((x) => p === x || p.startsWith(`${x}/`)) },
  { to: '/me', label: '我的', icon: UserRound, match: (p: string) => p === '/me' },
]

const SUBPAGE_TITLES: Record<string, string> = {
  '/plan': '学习规划',
  '/review': '复习',
  '/exercises': '习题',
  '/notes': '笔记',
  '/skills': '技能栈',
  '/translate': '翻译',
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [pathname])
  return null
}

export function AppShell() {
  const { settings, toggleTheme } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const path = location.pathname
  const info = levelInfo(settings.xp)
  const daily = useLiveQuery(() => getDailyState(), [settings.xp, settings.autoNote])
  const isSubpage = !!SUBPAGE_TITLES[path] || path.startsWith('/exercises/')
  const dark = (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark')
  const unreadDue = useLiveQuery(async () => {
    const items = await db.reviewItems.where('status').equals('active').toArray()
    return items.filter((r) => r.dueAt <= Date.now()).length
  }, [path])
  const today = new Date()
  const dateLabel = `${today.getMonth() + 1} 月 ${today.getDate()} 日`

  return (
    <div className="app-shell">
      <ScrollToTop />
      <aside className="sidebar">
        <div className="sidebar-top">
          <NavLink to="/" className="sidebar-brand" aria-label="回到今日">
            <Brand />
          </NavLink>
          <div className="sidebar-date mono">{dateLabel}{daily?.streak ? ` · 连续 ${daily.streak} 天` : ''}</div>
        </div>
        <nav className="sidebar-nav" aria-label="主导航">
          {NAV.map((item) => {
            const Icon = item.icon
            const active = item.match(path)
            return (
              <NavLink key={item.to} to={item.to} className={clsx('side-link', active && 'is-active')}>
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
                {item.to === '/learn' && (unreadDue ?? 0) > 0 && <span className="side-count mono">{unreadDue}</span>}
              </NavLink>
            )
          })}
        </nav>
        <div className="sidebar-card">
          <div className="side-level-row">
            <div>
              <div className="eyebrow mono">经验</div>
              <div className="side-level">Lv.{info.level} · {info.title}</div>
            </div>
            <Zap size={18} />
          </div>
          <div className="side-xp-bar"><span style={{ width: `${Math.round(info.progress * 100)}%` }} /></div>
          <div className="side-xp-meta mono">{info.currentXp} / {info.levelSpan} XP</div>
          <button type="button" className="side-focus-btn" onClick={() => navigate('/focus')}>
            <Focus size={16} />
            <span>开始专注</span>
            <span className="mono">25:00</span>
          </button>
        </div>
        <div className="sidebar-foot">
          <button type="button" className="side-utility" onClick={toggleTheme}>
            {dark ? <Sun size={16} /> : <Moon size={16} />}
            <span>{dark ? '切到白天' : '切到黑夜'}</span>
          </button>
          <NavLink to="/me" className="side-utility"><Settings size={16} /><span>设置与数据</span></NavLink>
          <div className="side-tag mono">V1.1</div>
        </div>
      </aside>

      <div className="app-main">
        <header className="mobile-top">
          <div className="mobile-top-left">
            {isSubpage && <IconButton label="返回" onClick={() => navigate(-1)}><ArrowLeft size={19} /></IconButton>}
            <NavLink to="/" className="mobile-brand" aria-label="回到今日">
              <Brand compact />
            </NavLink>
          </div>
          <div className="mobile-top-actions">
            <IconButton label="开始专注" onClick={() => navigate('/focus')}><Focus size={19} /></IconButton>
            <IconButton label={dark ? '切到白天' : '切到黑夜'} onClick={toggleTheme}>
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </IconButton>
          </div>
        </header>
        <main className="page-content">
          {settings.sync?.conflict && (
            <div className="sync-banner">
              <span>两台设备都有新改动，需要选择保留哪一份。</span>
              <Link to="/me">去处理</Link>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav" aria-label="底部导航">
        {NAV.map((item) => {
          const Icon = item.icon
          const active = item.match(path)
          return (
            <NavLink key={item.to} to={item.to} className={clsx('bottom-link', active && 'is-active')}>
              <span className="bottom-icon">
                <Icon size={21} strokeWidth={active ? 2.2 : 1.7} />
                {item.to === '/learn' && (unreadDue ?? 0) > 0 && <i className="bottom-dot" />}
              </span>
              <span>{item.label}</span>
            </NavLink>
          )
        })}
      </nav>
    </div>
  )
}
