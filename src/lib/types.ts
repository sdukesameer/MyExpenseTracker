export interface Expense {
  id: number | string
  user_id?: string
  amount: number
  type: string
  note: string | null
  date: string
  billed: boolean
  created_at?: string
  updated_at?: string
  /** Queued on this device, not yet in the database. */
  pending?: boolean
}

export type NewExpense = Pick<Expense, 'amount' | 'type' | 'date' | 'billed'> & { note: string }

export interface ExpenseType {
  id: number
  name: string
}

export interface Budget {
  id?: number
  monthly_billed_budget: number
  monthly_unbilled_budget: number
  budget_month: number
  budget_year: number
}

export interface RecurringRule {
  id: number
  amount: number
  type: string
  note: string
  billed: boolean
  day_of_month: number
  active: boolean
  last_added_year: number | null
  last_added_month: number | null
}

export type AlertScope = 'total' | 'billed' | 'unbilled'
export interface AlertRule { scope: AlertScope; percent: number }

export interface NotifySettings {
  /** A push at `hour` (IST) when nothing has been logged that day. */
  daily: boolean
  /** A push at `hour` when captured payments are still waiting to be filed. */
  pending: boolean
  hour: number
  /** A push when a budget alert level is crossed. */
  budget: boolean
  /** A push on the morning a recurring expense falls due. */
  recurring: boolean
  /** A Sunday-evening summary of the week. */
  weekly: boolean
}

export interface Settings {
  trackBilling: boolean
  defaultBilled: boolean
  budgetAlerts: boolean
  alertRules: AlertRule[]
  typeIcons: Record<string, string>
  typeColors: Record<string, string>
  /** A monthly limit per type, applied to every month. */
  categoryBudgets: Record<string, number>
  notify: NotifySettings
  /** Your name for a shop, by the bank's name for it in lower case. */
  shopNames: Record<string, string>
  /** Your picture: a small square JPEG as a data URL, or '' for the initial. */
  photo: string
  /** Recurring suggestions you turned down, by key. */
  ignoredRecurring: string[]
}

export interface Profile {
  user_id: string
  requires_password_reset?: boolean
  is_admin?: boolean
  settings?: Partial<Settings> | null
}
