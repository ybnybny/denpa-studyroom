import {
  Award,
  Battery,
  BookOpen,
  Calendar,
  Check,
  Compass,
  Lamp,
  Map,
  MessageSquare,
  Repeat,
  Sprout,
  Star,
  Target,
  Timer,
  Trophy,
  type LucideIcon,
} from 'lucide-react'

const GLYPHS: Record<string, LucideIcon> = {
  check: Check,
  calendar: Calendar,
  battery: Battery,
  lamp: Lamp,
  timer: Timer,
  radio: Timer,
  note: BookOpen,
  compass: Compass,
  repeat: Repeat,
  map: Map,
  seed: Sprout,
  star: Star,
  trophy: Trophy,
  message: MessageSquare,
  award: Award,
  target: Target,
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`brand ${compact ? 'brand-compact' : ''}`}>
      <span className="brand-mark" aria-hidden="true">自</span>
      <span className="brand-text">自习室</span>
    </span>
  )
}

export function SupplyGlyph({ icon, size = 22 }: { icon: string; size?: number }) {
  const Glyph = GLYPHS[icon] || Award
  return <Glyph size={size} strokeWidth={1.6} aria-hidden="true" />
}

// 旧插画组件的兼容占位；页面已不再使用角色形象。
export function RadioMascot(_props: { size?: number; className?: string }) {
  return null
}

export function MushroomMascot(_props: { size?: number; className?: string }) {
  return null
}

export function WaveLines() {
  return null
}
