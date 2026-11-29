import Dexie, { type Table } from 'dexie'
import type { Account, Category, Debt, Goal, GoalEntry, Recurring, Settings, Template, Transaction, WishItem } from './types'

// Nombre propio y fijo: los datos viven en IndexedDB de https://vladyslavlysyy.github.io
export const DB_NAME = 'margen-v1'

export class MargenDB extends Dexie {
  accounts!: Table<Account, string>
  categories!: Table<Category, string>
  transactions!: Table<Transaction, string>
  goals!: Table<Goal, string>
  goalEntries!: Table<GoalEntry, string>
  recurring!: Table<Recurring, string>
  debts!: Table<Debt, string>
  wishlist!: Table<WishItem, string>
  templates!: Table<Template, string>
  settings!: Table<Settings, string>

  constructor(name = DB_NAME) {
    super(name)
    this.version(1).stores({
      accounts: 'id, order',
      categories: 'id, order',
      transactions: 'id, date, type, accountId, categoryId, goalId, recurringId, debtId, createdAt',
      goals: 'id, priority, status',
      goalEntries: 'id, goalId, date, transactionId',
      recurring: 'id, nextDate',
      debts: 'id',
      wishlist: 'id',
      templates: 'id, order',
      settings: 'id',
    })
  }
}

export const db = new MargenDB()

export const TABLES = ['accounts', 'categories', 'transactions', 'goals', 'goalEntries', 'recurring', 'debts', 'wishlist', 'templates', 'settings'] as const
export type TableName = (typeof TABLES)[number]
