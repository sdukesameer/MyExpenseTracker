import { daysInMonth, pad2, type DateParts } from '@/lib/dates'
import type { RecurringRule } from '@/lib/types'

export const RECURRING_SQL = `CREATE TABLE IF NOT EXISTS recurring_expenses (
    id               BIGSERIAL PRIMARY KEY,
    user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    amount           DECIMAL(10,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
    type             TEXT NOT NULL,
    note             TEXT NOT NULL,
    billed           BOOLEAN NOT NULL DEFAULT FALSE,
    day_of_month     SMALLINT NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
    active           BOOLEAN NOT NULL DEFAULT TRUE,
    last_added_year  INTEGER,
    last_added_month SMALLINT,
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at       TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE recurring_expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage own recurring expenses"
    ON recurring_expenses FOR ALL USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_recurring_user
    ON recurring_expenses(user_id, active);`

/** The day a rule lands on in a month: day 31 is the 30th in June, the 28th/29th in February. */
export function recurringDay(rule: Pick<RecurringRule, 'day_of_month'>, year: number, month: number): number {
  return Math.min(Math.max(1, Number(rule.day_of_month) || 1), daysInMonth(year, month))
}

export function recurringDateFor(rule: Pick<RecurringRule, 'day_of_month'>, year: number, month: number): string {
  return `${year}-${pad2(month)}-${pad2(recurringDay(rule, year, month))}`
}

export const handledThisMonth = (rule: RecurringRule, year: number, month: number) =>
  Number(rule.last_added_year) === year && Number(rule.last_added_month) === month

/** Active rules whose day has come this month and that have not been added or skipped yet. */
export function dueRules(rules: RecurringRule[], today: DateParts): RecurringRule[] {
  return rules.filter((r) => r.active && !handledThisMonth(r, today.year, today.month) && today.day >= recurringDay(r, today.year, today.month))
}

/** Active, unhandled rules still to come later this month. */
export function upcomingRules(rules: RecurringRule[], today: DateParts): RecurringRule[] {
  return rules.filter((r) => r.active && !handledThisMonth(r, today.year, today.month) && today.day < recurringDay(r, today.year, today.month))
}

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}
