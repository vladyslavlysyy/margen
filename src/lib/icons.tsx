import {
  Activity, AlertTriangle, Archive, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Baby, Banknote, Beer, Bell, Bike, Book, BookOpen,
  Briefcase, Bus, Calculator, Calendar, Car, Cat, ChartColumn, ChartLine, ChartPie, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp,
  Clock, Coffee, Coins, Copy, CreditCard, Delete, Dog, Download, Dumbbell, Ellipsis, Euro, ExternalLink, Eye, Film, FlaskConical, Flower2, Fuel,
  Gamepad2, Gauge, Gift, GraduationCap, GripVertical, HandCoins, Handshake, Headphones, Heart, HeartPulse, History, Hotel, House, IdCard, Inbox, Info,
  KeyRound, Landmark, Laptop, Layers, Lightbulb, Lock, Map, MapPin, Minus, Moon, Mountain, Music, Package, Palette, PartyPopper, Pause, Pencil,
  PiggyBank, Pill, Pizza, Plane, Play, Plus, Popcorn, Receipt, RefreshCw, Repeat, Rocket, RotateCcw, Sailboat, ScanFace, School, Scissors, Search,
  Settings, Share, Shield, ShieldCheck, Shirt, ShoppingCart, SlidersHorizontal, Smartphone, Sparkles, Star, Stethoscope, Store, Sun, SunMoon, Tag,
  Target, Tent, Ticket, Trash2, TrainFront, TrendingDown, TrendingUp, Trophy, Tv, Umbrella, Undo2, Upload, Utensils, Vibrate, Wallet, Wand2, Waves,
  Wifi, Wrench, X, Zap, type LucideIcon,
} from 'lucide-react'

const MAP: Record<string, LucideIcon> = {
  activity: Activity, alert: AlertTriangle, archive: Archive, 'arrow-in': ArrowDownLeft, 'arrow-out': ArrowUpRight, transfer: ArrowLeftRight,
  baby: Baby, banknote: Banknote, beer: Beer, bell: Bell, bike: Bike, book: Book, 'book-open': BookOpen, briefcase: Briefcase, bus: Bus,
  calculator: Calculator, calendar: Calendar, car: Car, cat: Cat, bars: ChartColumn, line: ChartLine, pie: ChartPie, check: Check,
  'chevron-down': ChevronDown, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, help: CircleHelp, clock: Clock, coffee: Coffee,
  coins: Coins, copy: Copy, 'credit-card': CreditCard, delete: Delete, dog: Dog, download: Download, dumbbell: Dumbbell, ellipsis: Ellipsis,
  euro: Euro, external: ExternalLink, eye: Eye, film: Film, flask: FlaskConical, flower: Flower2, fuel: Fuel, gamepad: Gamepad2, gauge: Gauge,
  gift: Gift, 'graduation-cap': GraduationCap, grip: GripVertical, 'hand-coins': HandCoins, handshake: Handshake, headphones: Headphones,
  heart: Heart, 'heart-pulse': HeartPulse, history: History, hotel: Hotel, house: House, 'id-card': IdCard, inbox: Inbox, info: Info,
  key: KeyRound, landmark: Landmark, laptop: Laptop, layers: Layers, lightbulb: Lightbulb, lock: Lock, map: Map, 'map-pin': MapPin, minus: Minus,
  moon: Moon, mountain: Mountain, music: Music, package: Package, palette: Palette, party: PartyPopper, pause: Pause, pencil: Pencil,
  piggy: PiggyBank, pill: Pill, pizza: Pizza, plane: Plane, play: Play, plus: Plus, popcorn: Popcorn, receipt: Receipt, refresh: RefreshCw,
  repeat: Repeat, rocket: Rocket, undo: RotateCcw, sailboat: Sailboat, 'scan-face': ScanFace, school: School, scissors: Scissors, search: Search,
  settings: Settings, share: Share, shield: Shield, 'shield-check': ShieldCheck, shirt: Shirt, 'shopping-cart': ShoppingCart,
  sliders: SlidersHorizontal, smartphone: Smartphone, sparkles: Sparkles, star: Star, stethoscope: Stethoscope, store: Store, sun: Sun,
  'sun-moon': SunMoon, tag: Tag, target: Target, tent: Tent, ticket: Ticket, trash: Trash2, train: TrainFront, 'trending-down': TrendingDown,
  trending: TrendingUp, trophy: Trophy, tv: Tv, umbrella: Umbrella, 'undo-2': Undo2, upload: Upload, utensils: Utensils, vibrate: Vibrate,
  wallet: Wallet, wand: Wand2, waves: Waves, wifi: Wifi, wrench: Wrench, x: X, zap: Zap,
}

/** Iconos que se pueden elegir para categorías, cuentas y metas. */
export const PICKABLE_ICONS = [
  'shopping-cart', 'utensils', 'coffee', 'pizza', 'beer', 'bus', 'train', 'car', 'fuel', 'bike', 'plane', 'house', 'hotel', 'repeat',
  'gamepad', 'film', 'popcorn', 'music', 'headphones', 'tv', 'shirt', 'scissors', 'heart-pulse', 'pill', 'stethoscope', 'dumbbell',
  'graduation-cap', 'school', 'book-open', 'laptop', 'smartphone', 'wifi', 'zap', 'gift', 'party', 'heart', 'dog', 'cat', 'baby',
  'wrench', 'package', 'store', 'ticket', 'tent', 'mountain', 'sailboat', 'waves', 'map', 'umbrella', 'shield', 'piggy', 'target',
  'trophy', 'star', 'rocket', 'id-card', 'key', 'briefcase', 'wallet', 'credit-card', 'banknote', 'landmark', 'coins', 'palette',
  'flower', 'lightbulb', 'receipt', 'tag', 'ellipsis',
]

export function Icon({ name, size = 20, strokeWidth = 2, className }: { name: string; size?: number; strokeWidth?: number; className?: string }) {
  const C = MAP[name] ?? Tag
  return <C size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
}

export function IconBubble({ name, color, size = 38, square }: { name: string; color: string; size?: number; square?: boolean }) {
  return (
    <span className={'ico' + (square ? ' sq' : '')} style={{ width: size, height: size, background: hexAlpha(color, 0.18), color: darken(color) }}>
      <Icon name={name} size={Math.round(size * 0.5)} />
    </span>
  )
}

export function hexAlpha(hex: string, a: number): string {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

/** Versión más oscura del color para iconos sobre fondo claro (en oscuro se aclara con CSS var). */
export function darken(hex: string): string {
  if (document.documentElement.dataset.theme === 'dark') return hex
  const h = hex.replace('#', '')
  const n = parseInt(h, 16)
  const f = 0.62
  const r = Math.round(((n >> 16) & 255) * f)
  const g = Math.round(((n >> 8) & 255) * f)
  const b = Math.round((n & 255) * f)
  return `rgb(${r}, ${g}, ${b})`
}
