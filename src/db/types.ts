// Modelo de datos de Margen.
// Todos los importes son ENTEROS EN CÉNTIMOS. Todas las fechas de negocio son 'YYYY-MM-DD'.

export type ID = string
export type Cents = number
export type ISODate = string // 'YYYY-MM-DD'

export type AccountType = 'cash' | 'card' | 'savings' | 'other'

export interface Account {
  id: ID
  name: string
  type: AccountType
  initialBalance: Cents
  color: string
  icon: string
  archived: boolean
  order: number
  createdAt: number
}

export type CategoryKind = 'essential' | 'variable' | 'leisure'

export interface Category {
  id: ID
  name: string
  icon: string
  color: string
  kind: CategoryKind
  monthlyBudget: Cents | null
  order: number
  archived: boolean
}

export type TxType = 'expense' | 'income' | 'transfer' | 'adjustment' | 'debt'

export type IncomeSource = 'gift' | 'received' | 'salary' | 'extra' | 'refund' | 'freelance'

export interface Transaction {
  id: ID
  date: ISODate
  createdAt: number
  type: TxType
  /**
   * expense / income / transfer: siempre > 0.
   * adjustment / debt: con signo (+ entra dinero en la cuenta, − sale).
   */
  amount: Cents
  accountId: ID
  toAccountId?: ID | null // solo transfer
  categoryId?: ID | null // solo expense
  incomeSource?: IncomeSource | null // solo income
  note: string
  goalId?: ID | null // gasto pagado con el dinero apartado de una meta
  recurringId?: ID | null
  debtId?: ID | null
  excludeFromPace?: boolean // compra excepcional: no cuenta para tu ritmo medio
  deletedAt?: number | null // papelera
  // Reservado para autónomo (no se usa todavía)
  vatRate?: number | null
  irpfRate?: number | null
  deductible?: boolean | null
  client?: string | null
  invoiceNumber?: string | null
}

export type GoalStatus = 'active' | 'paused' | 'done' | 'cancelled'

export interface Goal {
  id: ID
  name: string
  icon: string
  color: string
  target: Cents
  targetDate: ISODate | null
  priority: number // 0 = la más importante
  status: GoalStatus
  monthlyPlan: Cents | null // aportación mensual que decides tú (modo manual)
  note: string
  createdAt: number
  completedAt: number | null
}

export type GoalEntryKind = 'contribution' | 'withdrawal' | 'spend' | 'release' | 'roundup'

export interface GoalEntry {
  id: ID
  goalId: ID
  date: ISODate
  createdAt: number
  /** + aporta a la meta, − saca de la meta */
  amount: Cents
  kind: GoalEntryKind
  note: string
  transactionId?: ID | null
}

export type Frequency = 'weekly' | 'monthly' | 'yearly' | 'days'

export interface Recurring {
  id: ID
  name: string
  type: 'expense' | 'income'
  amount: Cents
  frequency: Frequency
  every: number // cada N semanas/meses/años/días
  anchorDate: ISODate // fecha de la primera ocurrencia (define el día)
  nextDate: ISODate // próxima ocurrencia aún no apuntada
  endDate: ISODate | null
  accountId: ID
  categoryId: ID | null
  incomeSource: IncomeSource | null
  essential: boolean
  subscription: boolean
  active: boolean
  autoConfirm: boolean
  previousAmount: Cents | null // para detectar subidas de precio
  createdAt: number
}

export type DebtDirection = 'theyOwe' | 'iOwe'

export interface Debt {
  id: ID
  person: string
  direction: DebtDirection
  note: string
  createdAt: number
  closed: boolean
}

export type WishStatus = 'waiting' | 'bought' | 'discarded'

export interface WishItem {
  id: ID
  name: string
  price: Cents
  note: string
  createdAt: number
  waitDays: number
  status: WishStatus
}

export interface Template {
  id: ID
  name: string
  amount: Cents
  categoryId: ID | null
  accountId: ID | null
  order: number
}

export type IncomeMode = 'none' | 'fixed' | 'variable' | 'freelance'
export type AllocationMode = 'manual' | 'cascade' | 'proportional'
export type ThemeMode = 'system' | 'light' | 'dark'

export interface Settings {
  id: 'main'
  onboardingDone: boolean
  sampleData: boolean
  monthStartDay: number // 1..28
  incomeMode: IncomeMode
  incomeAmount: Cents // salario base o estimación inicial
  incomePayDay: number // 1..31
  planUntil: ISODate | null // sin ingresos: hasta cuándo debe durar el dinero
  allocationMode: AllocationMode
  surplusToGoalsPct: number // 0..100: parte de un ingreso extra que propones apartar
  roundUpEnabled: boolean
  roundUpGoalId: ID | null
  remindersEnabled: boolean
  reminderLogDays: number // aviso si llevas N días sin apuntar
  reminderUpcoming: boolean
  reminderBackupDays: number
  badgeEnabled: boolean
  hapticsEnabled: boolean
  theme: ThemeMode
  lockEnabled: boolean
  pinHash: string | null
  pinSalt: string | null
  passkeyId: string | null
  lastBackupAt: number | null
  lastOpenedAt: number | null
  createdAt: number
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  onboardingDone: false,
  sampleData: false,
  monthStartDay: 1,
  incomeMode: 'none',
  incomeAmount: 0,
  incomePayDay: 1,
  planUntil: null,
  allocationMode: 'manual',
  surplusToGoalsPct: 50,
  roundUpEnabled: false,
  roundUpGoalId: null,
  remindersEnabled: false,
  reminderLogDays: 3,
  reminderUpcoming: true,
  reminderBackupDays: 14,
  badgeEnabled: false,
  hapticsEnabled: true,
  theme: 'system',
  lockEnabled: false,
  pinHash: null,
  pinSalt: null,
  passkeyId: null,
  lastBackupAt: null,
  lastOpenedAt: null,
  createdAt: 0,
}

/** Todo el estado de la app, en memoria, para el motor de cálculo. */
export interface DataSet {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[] // sin los de la papelera
  goals: Goal[]
  goalEntries: GoalEntry[]
  recurring: Recurring[]
  debts: Debt[]
  wishlist: WishItem[]
  templates: Template[]
  settings: Settings
}
