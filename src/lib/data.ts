/* ---------------------------------------------------------------------------
   Data: every read and write the app makes, behind TanStack Query.

   A personal ledger is small (a few thousand rows over years), so the whole
   expense list is loaded once, paged past PostgREST's 1000-row cap, and every
   view — dashboard, activity, insights, search — is computed from that one
   cached copy. That makes filtering and charts instant, keeps the views from
   disagreeing with each other, and means one refetch after a write updates
   everything at once.
   --------------------------------------------------------------------------- */

import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase, isOfflineError, errorMessage } from './supabase'
import { useUser } from './auth'
import { pendingExpenses, queueExpense, removeQueued } from './outbox'
import { toast } from './toast'
import { money } from './money'
import { formatDate, splitISO } from './dates'
import { MAX_AMOUNT, MAX_NOTE_LENGTH } from './config'
import type { Budget, Expense, ExpenseType, NewExpense, RecurringRule } from './types'

const PAGE = 1000

export const keys = {
  expenses: (uid: string) => ['expenses', uid] as const,
  pending: (uid: string) => ['pending', uid] as const,
  types: (uid: string) => ['types', uid] as const,
  budgets: (uid: string) => ['budgets', uid] as const,
  recurring: (uid: string) => ['recurring', uid] as const,
}

const normalize = (r: Expense): Expense => ({ ...r, amount: Number(r.amount), billed: !!r.billed, note: r.note ?? '' })

async function fetchAllExpenses(uid: string): Promise<Expense[]> {
  const out: Expense[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('expenses')
      .select('id, amount, type, note, date, billed, created_at, updated_at')
      .eq('user_id', uid)
      .order('date', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...(data as Expense[]).map(normalize))
    if (!data || data.length < PAGE) break
  }
  return out
}

/** Every expense, newest first, with this device's queued ones included. */
export function useExpenses() {
  const user = useUser()
  const saved = useQuery({ queryKey: keys.expenses(user.id), queryFn: () => fetchAllExpenses(user.id), staleTime: 60_000 })
  const pending = useQuery({ queryKey: keys.pending(user.id), queryFn: () => pendingExpenses(user.id), staleTime: Infinity, networkMode: 'always' })
  const all = useMemo(() => {
    const list = [...(pending.data ?? []), ...(saved.data ?? [])]
    return list.sort((a, b) => (a.date === b.date ? (String(b.created_at ?? '') > String(a.created_at ?? '') ? 1 : -1) : a.date < b.date ? 1 : -1))
  }, [saved.data, pending.data])
  return { expenses: all, isLoading: saved.isLoading, error: saved.error, refetch: saved.refetch, pendingCount: pending.data?.length ?? 0 }
}

export function useTypes() {
  const user = useUser()
  const q = useQuery({
    queryKey: keys.types(user.id),
    queryFn: async () => {
      const { data, error } = await supabase.from('expense_types').select('id, name').eq('user_id', user.id).order('name')
      if (error) throw error
      return data as ExpenseType[]
    },
    staleTime: 5 * 60_000,
  })
  return { types: q.data ?? [], names: useMemo(() => (q.data ?? []).map((t) => t.name), [q.data]), isLoading: q.isLoading }
}

export function useBudgets() {
  const user = useUser()
  const q = useQuery({
    queryKey: keys.budgets(user.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_budgets')
        .select('id, monthly_billed_budget, monthly_unbilled_budget, budget_month, budget_year')
        .eq('user_id', user.id)
      if (error) throw error
      return (data as Budget[]).map((b) => ({ ...b, monthly_billed_budget: Number(b.monthly_billed_budget), monthly_unbilled_budget: Number(b.monthly_unbilled_budget) }))
    },
    staleTime: 5 * 60_000,
  })
  const find = (year: number, month: number) => q.data?.find((b) => b.budget_year === year && b.budget_month === month) ?? null
  return { budgets: q.data ?? [], budgetFor: find, isLoading: q.isLoading }
}

/** Recurring rules. `available` is false until the optional migration has run. */
export function useRecurring() {
  const user = useUser()
  const q = useQuery({
    queryKey: keys.recurring(user.id),
    queryFn: async () => {
      const { data, error } = await supabase.from('recurring_expenses').select('*').eq('user_id', user.id).order('day_of_month')
      if (error) {
        if (/relation|does not exist|schema cache|not find/i.test(error.message)) return { available: false, rules: [] as RecurringRule[] }
        throw error
      }
      return { available: true, rules: (data as RecurringRule[]).map((r) => ({ ...r, amount: Number(r.amount) })) }
    },
    staleTime: 5 * 60_000,
  })
  return { rules: q.data?.rules ?? [], available: q.data?.available ?? true, isLoading: q.isLoading }
}

/* ------------------------------- writes ---------------------------------- */

export function validateExpense(f: Partial<NewExpense>): string | null {
  const amount = Number(f.amount)
  if (!Number.isFinite(amount) || amount <= 0) return 'Enter an amount above zero'
  if (amount > MAX_AMOUNT) return `The most one expense can be is ${money(MAX_AMOUNT)}`
  if (!f.type || !String(f.type).trim()) return 'Pick a type'
  if (!f.note || !String(f.note).trim()) return 'Add a short note'
  if (String(f.note).length > MAX_NOTE_LENGTH) return `Keep the note under ${MAX_NOTE_LENGTH} characters`
  if (!f.date || !splitISO(f.date)) return 'Pick a valid date'
  return null
}

export function invalidateLedger(qc: QueryClient, uid: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: keys.expenses(uid) }),
    qc.invalidateQueries({ queryKey: keys.pending(uid) }),
  ])
}

async function findSameDayDuplicate(uid: string, f: NewExpense): Promise<Expense | null> {
  try {
    const { data } = await supabase
      .from('expenses')
      .select('id, note, amount, type, date, billed')
      .eq('user_id', uid)
      .eq('date', f.date)
      .eq('type', f.type)
      .eq('amount', f.amount)
      .limit(1)
    return (data?.[0] as Expense) ?? null
  } catch {
    // A warning that cannot be looked up must never block the write.
    return null
  }
}

export interface AddOptions {
  /** Ask before adding the same amount, type and date twice. */
  warnDuplicate?: boolean
  confirmDuplicate?: (clash: Expense) => Promise<boolean>
  message?: string
  quiet?: boolean
}

/**
 * The one write path for a new expense: validate, insert (or queue offline),
 * refresh every view, offer an undo. Returns the saved row, or null.
 */
export function useAddExpense() {
  const user = useUser()
  const qc = useQueryClient()
  const remove = useDeleteExpense()
  return useMutation({
    mutationFn: async ({ fields, opts = {} }: { fields: NewExpense; opts?: AddOptions }): Promise<Expense | null> => {
      const clean: NewExpense = { ...fields, note: fields.note.trim(), type: fields.type.trim(), amount: Math.round(Number(fields.amount) * 100) / 100 }
      const problem = validateExpense(clean)
      if (problem) {
        toast(problem, 'error')
        return null
      }
      if (opts.warnDuplicate && opts.confirmDuplicate) {
        const clash = await findSameDayDuplicate(user.id, clean)
        if (clash && !(await opts.confirmDuplicate(clash))) return null
      }
      try {
        const { data, error } = await supabase
          .from('expenses')
          .insert([{ user_id: user.id, ...clean }])
          .select('id, amount, type, note, date, billed, created_at, updated_at')
          .single()
        if (error) throw error
        const row = normalize(data as Expense)
        qc.setQueryData<Expense[]>(keys.expenses(user.id), (old) => (old ? [row, ...old] : old))
        void invalidateLedger(qc, user.id)
        if (!opts.quiet)
          toast(opts.message ?? `Added ${money(row.amount)} · ${row.type}`, 'success', {
            action: { label: 'Undo', onClick: () => remove.mutate({ expense: row, silent: true }) },
          })
        return row
      } catch (error) {
        if (isOfflineError(error)) {
          const queued = await queueExpense(clean, user.id)
          await qc.invalidateQueries({ queryKey: keys.pending(user.id) })
          toast('Saved on this device — it will sync when you reconnect', 'warning')
          return queued
        }
        toast(`Could not add that: ${errorMessage(error)}`, 'error')
        return null
      }
    },
  })
}

export function useUpdateExpenses() {
  const user = useUser()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (edits: { id: Expense['id']; patch: Partial<NewExpense> }[]) => {
      let failed = 0
      for (const { id, patch } of edits) {
        if (typeof id === 'string') continue
        const { error } = await supabase
          .from('expenses')
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq('id', id)
          .eq('user_id', user.id)
        if (error) failed++
      }
      await invalidateLedger(qc, user.id)
      if (failed) toast(`${failed} change${failed > 1 ? 's' : ''} could not be saved`, 'error')
      else toast(edits.length === 1 ? 'Saved' : `Saved ${edits.length} changes`, 'success')
      return failed === 0
    },
  })
}

/** Delete, with an undo that puts the same row back. Queued rows are just discarded. */
export function useDeleteExpense() {
  const user = useUser()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ expense, silent }: { expense: Expense; silent?: boolean }) => {
      if (expense.pending || typeof expense.id === 'string') {
        await removeQueued(String(expense.id))
        await qc.invalidateQueries({ queryKey: keys.pending(user.id) })
        if (!silent) toast('Removed from the offline queue', 'success')
        return true
      }
      qc.setQueryData<Expense[]>(keys.expenses(user.id), (old) => old?.filter((e) => e.id !== expense.id))
      const { error } = await supabase.from('expenses').delete().eq('id', expense.id).eq('user_id', user.id)
      if (error) {
        await invalidateLedger(qc, user.id)
        toast(`Could not delete: ${errorMessage(error)}`, 'error')
        return false
      }
      void invalidateLedger(qc, user.id)
      if (!silent)
        toast(`Deleted ${money(expense.amount)} · ${expense.note || expense.type}`, 'info', {
          action: {
            label: 'Undo',
            onClick: async () => {
              const { error: e } = await supabase.from('expenses').insert([
                { user_id: user.id, amount: expense.amount, type: expense.type, note: expense.note ?? '', date: expense.date, billed: expense.billed },
              ])
              await invalidateLedger(qc, user.id)
              toast(e ? `Could not restore: ${e.message}` : 'Restored', e ? 'error' : 'success')
            },
          },
        })
      return true
    },
  })
}

export function useDeleteMany() {
  const user = useUser()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (rows: Expense[]) => {
      const ids = rows.filter((r) => typeof r.id === 'number').map((r) => r.id as number)
      for (const r of rows) if (typeof r.id === 'string') await removeQueued(r.id)
      if (ids.length) {
        const { error } = await supabase.from('expenses').delete().in('id', ids).eq('user_id', user.id)
        if (error) toast(`Could not delete: ${error.message}`, 'error')
        else
          toast(`Deleted ${rows.length} expenses`, 'info', {
            action: {
              label: 'Undo',
              onClick: async () => {
                await supabase.from('expenses').insert(
                  rows.filter((r) => typeof r.id === 'number').map((r) => ({ user_id: user.id, amount: r.amount, type: r.type, note: r.note ?? '', date: r.date, billed: r.billed })),
                )
                await invalidateLedger(qc, user.id)
                toast('Restored', 'success')
              },
            },
          })
      }
      await invalidateLedger(qc, user.id)
    },
  })
}

/** Send everything queued offline. Returns how many went. */
let flushing = false
export async function flushOutbox(qc: QueryClient, uid: string, { quiet = false } = {}): Promise<number> {
  if (flushing || !navigator.onLine) return 0
  const rows = (await pendingExpenses(uid)).reverse()
  if (!rows.length) return 0
  flushing = true
  let sent = 0
  try {
    for (const row of rows) {
      let failure: unknown = null
      try {
        const { error } = await supabase.from('expenses').insert([{ user_id: uid, amount: row.amount, date: row.date, type: row.type, note: row.note, billed: row.billed }])
        failure = error
      } catch (e) {
        failure = e
      }
      if (!failure) {
        await removeQueued(String(row.id))
        sent++
        continue
      }
      if (isOfflineError(failure)) break
      // Not a verdict on the row (an expired session, a server or proxy error): keep it for next time.
      if (!/^2[23]/.test(String((failure as { code?: string }).code ?? ''))) {
        if (!quiet) toast(`"${row.note || 'An expense'}" is still on this device — it could not sync yet`, 'warning')
        continue
      }
      // Refused rather than unsent: retrying forever would block everything behind it.
      await removeQueued(String(row.id))
      toast(`Could not sync "${row.note || 'an expense'}": ${errorMessage(failure, 'rejected')}`, 'error')
    }
  } finally {
    flushing = false
  }
  await invalidateLedger(qc, uid)
  if (sent && !quiet) toast(sent === 1 ? 'Synced the expense saved offline' : `Synced ${sent} expenses saved offline`, 'success')
  return sent
}

/* ------------------------------- types ----------------------------------- */

export function useTypeMutations() {
  const user = useUser()
  const qc = useQueryClient()
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: keys.types(user.id) }), invalidateLedger(qc, user.id)])
  return {
    add: async (name: string) => {
      const clean = name.trim().replace(/\s+/g, ' ')
      if (!clean) return toast('Give the type a name', 'error'), false
      if (clean.length > 40) return toast('Keep type names under 40 characters', 'error'), false
      const existing = (qc.getQueryData<ExpenseType[]>(keys.types(user.id)) ?? []).find((t) => t.name.toLowerCase() === clean.toLowerCase())
      if (existing) return toast(`"${existing.name}" already exists`, 'error'), false
      const { error } = await supabase.from('expense_types').insert([{ user_id: user.id, name: clean }])
      if (error) return toast(errorMessage(error), 'error'), false
      await refresh()
      toast(`Added "${clean}"`, 'success')
      return clean
    },
    rename: async (from: string, to: string) => {
      const clean = to.trim().replace(/\s+/g, ' ')
      if (!clean || clean === from) return false
      const clash = (qc.getQueryData<ExpenseType[]>(keys.types(user.id)) ?? []).find((t) => t.name.toLowerCase() === clean.toLowerCase() && t.name !== from)
      if (clash) return toast(`"${clash.name}" already exists — use Merge instead`, 'error'), false
      const a = await supabase.from('expense_types').update({ name: clean }).eq('name', from).eq('user_id', user.id)
      if (a.error) return toast(errorMessage(a.error), 'error'), false
      const b = await supabase.from('expenses').update({ type: clean }).eq('type', from).eq('user_id', user.id)
      if (b.error) toast(`Renamed, but past expenses kept the old name: ${b.error.message}`, 'warning')
      await supabase.from('recurring_expenses').update({ type: clean }).eq('type', from).eq('user_id', user.id)
      await refresh()
      toast(`Renamed to "${clean}"`, 'success')
      return true
    },
    /** Move every expense of `from` into `into`, then delete `from`. */
    merge: async (from: string, into: string) => {
      const a = await supabase.from('expenses').update({ type: into }).eq('type', from).eq('user_id', user.id)
      if (a.error) return toast(errorMessage(a.error), 'error'), false
      await supabase.from('recurring_expenses').update({ type: into }).eq('type', from).eq('user_id', user.id)
      await supabase.from('expense_types').delete().eq('name', from).eq('user_id', user.id)
      await refresh()
      toast(`Merged "${from}" into "${into}"`, 'success')
      return true
    },
    remove: async (name: string) => {
      const { data } = await supabase.from('expenses').select('id').eq('user_id', user.id).eq('type', name).limit(1)
      if (data?.length) return toast(`"${name}" is still used — merge it into another type instead`, 'error'), false
      const { error } = await supabase.from('expense_types').delete().eq('name', name).eq('user_id', user.id)
      if (error) return toast(errorMessage(error), 'error'), false
      await refresh()
      toast(`Deleted "${name}"`, 'success')
      return true
    },
  }
}

/* ------------------------------- budgets --------------------------------- */

export function useSaveBudget() {
  const user = useUser()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ year, month, billed, unbilled }: { year: number; month: number; billed: number; unbilled: number }) => {
      const { error } = await supabase.from('user_budgets').upsert(
        [{ user_id: user.id, budget_year: year, budget_month: month, monthly_billed_budget: billed, monthly_unbilled_budget: unbilled, updated_at: new Date().toISOString() }],
        { onConflict: 'user_id,budget_month,budget_year' },
      )
      if (error) {
        toast(`Could not save the budget: ${error.message}`, 'error')
        return false
      }
      await qc.invalidateQueries({ queryKey: keys.budgets(user.id) })
      toast('Budget saved', 'success')
      return true
    },
  })
}

export const duplicateMessage = (clash: Expense) =>
  `You already logged ${money(clash.amount)} of ${clash.type} on ${formatDate(clash.date)} — "${clash.note || 'no description'}". Add this one as well?`
