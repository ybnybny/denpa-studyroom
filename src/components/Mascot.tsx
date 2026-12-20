import {
  Battery,
  Bell,
  BookOpen,
  Box,
  Calendar,
  Candy,
  CassetteTape,
  Circle,
  Coffee,
  Compass,
  Cookie,
  Film,
  Key,
  Lamp,
  Lightbulb,
  Mail,
  Map,
  Milk,
  Package,
  Pencil,
  Radio,
  Repeat,
  Shirt,
  Sprout,
  Star,
  StickyNote,
  Ticket,
  Timer,
  Umbrella,
  Waves,
  type LucideIcon,
} from 'lucide-react'

const GLYPHS: Record<string, LucideIcon> = {
  coffee: Coffee,
  can: Package,
  cookie: Cookie,
  map: Map,
  cassette: CassetteTape,
  marble: Circle,
  battery: Battery,
  note: StickyNote,
  mushroom: Sprout,
  lamp: Lamp,
  ticket: Ticket,
  bulb: Lightbulb,
  candy: Candy,
  bell: Bell,
  scarf: Shirt,
  star: Star,
  bottle: Milk,
  calendar: Calendar,
  lighthouse: Lightbulb,
  postcard: Mail,
  radio: Radio,
  umbrella: Umbrella,
  key: Key,
  seed: Sprout,
  tea: Coffee,
  sock: Shirt,
  compass: Compass,
  film: Film,
  can_alt: Package,
  map_alt: Map,
  book: BookOpen,
  check: Star,
  signal: Waves,
  timer: Timer,
  repeat: Repeat,
  pencil: Pencil,
  lamp_alt: Lamp,
  compass_alt: Compass,
  radio_alt: Radio,
}

export function SupplyGlyph({ icon, size = 22 }: { icon: string; size?: number }) {
  const Glyph = GLYPHS[icon] || Box
  return <Glyph size={size} strokeWidth={1.5} aria-hidden="true" />
}

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="14" y="29" width="36" height="24" rx="5" />
      <path d="M33 29L40 13" />
      <circle cx="40" cy="13" r="1.8" fill="currentColor" stroke="none" />
      <path d="M44 8C48 10 51 13 52 17" />
      <path d="M48 4C54 7 58 11 59 17" />
      <circle cx="24" cy="38" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="32" cy="38" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="41" cy="38" r="2.6" />
      <path d="M23 47H34" />
      <path d="M22 53L20 58M43 53L45 58" />
    </svg>
  )
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand">
      <span className="brand-mark"><LogoMark size={compact ? 28 : 32} /></span>
      <span className="brand-text">
        <span className="brand-name">电波自习室</span>
        {!compact && <span className="brand-sub mono">FM 87.6 · STUDY RADIO</span>}
      </span>
    </div>
  )
}

export function RadioMascot({ size = 170, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={Math.round(size * 0.82)}
      viewBox="0 0 220 180"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M116 86L146 36" />
      <circle cx="146" cy="36" r="4" fill="currentColor" stroke="none" />
      <path d="M164 18C174 25 181 34 184 45" />
      <path d="M177 7C191 17 201 30 204 45" />
      <path d="M190 -5C208 8 219 24 221 42" opacity="0.5" />
      <rect x="52" y="82" width="116" height="68" rx="13" />
      <path d="M76 150L70 168M146 150L152 168" />
      <circle cx="82" cy="106" r="4.4" fill="currentColor" stroke="none" />
      <circle cx="104" cy="106" r="4.4" fill="currentColor" stroke="none" />
      <circle cx="137" cy="106" r="7.5" />
      <path d="M137 106L144 99" />
      <path d="M76 124H106M76 132H106M76 140H94" strokeWidth="2" opacity="0.7" />
      <path d="M43 151C43 139 51 132 62 132C73 132 81 139 81 151Z" fill="currentColor" stroke="none" />
      <rect x="56" y="148" width="10" height="14" rx="2" fill="currentColor" stroke="none" />
      <path d="M10 140L22 134M8 124L22 124" opacity="0.4" />
    </svg>
  )
}

export function MushroomMascot({ size = 120, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={Math.round(size * 0.9)}
      viewBox="0 0 140 126"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M30 70C30 42 47 24 70 24C93 24 110 42 110 70Z" fill="currentColor" stroke="none" opacity="0.1" />
      <path d="M28 70C28 42 46 22 70 22C94 22 112 42 112 70Z" />
      <path d="M58 70V98C58 105 63 110 70 110C77 110 82 105 82 98V70" />
      <circle cx="60" cy="86" r="2.4" fill="currentColor" stroke="none" />
      <circle cx="80" cy="86" r="2.4" fill="currentColor" stroke="none" />
      <path d="M65 94C67 96 73 96 75 94" />
      <circle cx="46" cy="47" r="5" />
      <circle cx="88" cy="38" r="3.5" />
      <circle cx="72" cy="56" r="2.5" />
      <path d="M18 22L14 32M34 10L32 20M122 26L126 36" opacity="0.45" />
    </svg>
  )
}

export function WaveLines() {
  return (
    <svg className="hero-waves" viewBox="0 0 160 70" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M8 58C28 58 34 44 34 28" opacity="0.35" />
      <path d="M28 60C52 60 62 42 62 20" opacity="0.5" />
      <path d="M50 62C82 62 94 38 94 8" opacity="0.7" />
      <path d="M74 64C112 64 128 34 128 -4" opacity="0.9" />
    </svg>
  )
}
