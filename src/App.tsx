import { Component, type ErrorInfo, type ReactNode } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppProvider, useApp } from './app/AppContext'
import { AppShell } from './components/Layout'
import { Onboarding } from './pages/Onboarding'
import { Home } from './pages/Home'
import { ChatList } from './pages/ChatList'
import { ChatDetail } from './pages/ChatDetail'
import { Schedule } from './pages/Schedule'
import { PlanPage } from './pages/Plan'
import { Learn } from './pages/Learn'
import { ReviewPage } from './pages/Review'
import { Exercises } from './pages/Exercises'
import { ExerciseDetail } from './pages/ExerciseDetail'
import { Notes } from './pages/Notes'
import { NoteDetail } from './pages/NoteDetail'
import { Skills } from './pages/Skills'
import { Translate } from './pages/Translate'
import { Resources } from './pages/Resources'
import { Me } from './pages/Me'
import { Focus } from './pages/Focus'

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[电波自习室] render error', error, info)
  }
  render() {
    if (this.state.error) {
      return (
        <div className="fatal-screen">
          <div className="fatal-mark">FM 87.6</div>
          <h1>电台卡了一下。</h1>
          <p>不是你的问题。刷新页面一般就好了；你的记录都在本机，不会丢。</p>
          <p className="fatal-detail mono">{this.state.error.message}</p>
          <button type="button" className="btn btn-primary btn-md" onClick={() => window.location.reload()}>刷新重试</button>
        </div>
      )
    }
    return this.props.children
  }
}

function AppRoutes() {
  const { settings } = useApp()
  if (!settings.onboarded || !settings.apiKey.trim()) {
    return <Onboarding />
  }
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<Home />} />
        <Route path="/chat" element={<ChatList />} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/learn" element={<Learn />} />
        <Route path="/plan" element={<PlanPage />} />
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/exercises" element={<Exercises />} />
        <Route path="/exercises/:id" element={<ExerciseDetail />} />
        <Route path="/notes" element={<Notes />} />
        <Route path="/skills" element={<Skills />} />
        <Route path="/translate" element={<Translate />} />
        <Route path="/resources" element={<Resources />} />
        <Route path="/me" element={<Me />} />
      </Route>
      <Route path="/chat/:id" element={<ChatDetail />} />
      <Route path="/notes/:id" element={<NoteDetail />} />
      <Route path="/focus" element={<Focus />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </HashRouter>
    </ErrorBoundary>
  )
}
