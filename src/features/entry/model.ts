import { useMemo, useSyncExternalStore } from 'react'
import { useExpenses, useTypes } from '@/lib/data'
import { formatDate, splitISO, todayISO } from '@/lib/dates'
import { buildQuickModel, type QuickModel } from './parser'

/** The quick-add model, built from the 400 most recently touched expenses. */
export function useQuickModel(): { model: QuickModel; typeNames: string[] } {
  const { expenses } = useExpenses()
  const { names } = useTypes()
  const model = useMemo(() => {
    const recent = expenses
      .filter((e) => !e.pending)
      .slice()
      .sort((a, b) => String(b.updated_at ?? b.date).localeCompare(String(a.updated_at ?? a.date)))
      .slice(0, 400)
    return buildQuickModel(recent)
  }, [expenses])
  return { model, typeNames: names }
}

/* ---------------------------------------------------------------------------
   The working date: what new expenses are filed on. It survives each add for
   the rest of the session, so catching up on a missed day means picking it
   once; quick add and presets use it too, so they never disagree with the
   form about which day it is. A reload goes back to today.
   --------------------------------------------------------------------------- */

let working: string | null = null
const listeners = new Set<() => void>()

export function setWorkingDate(iso: string | null) {
  working = iso && splitISO(iso) && iso !== todayISO() ? iso : null
  listeners.forEach((l) => l())
}

export function getWorkingDate(): string {
  return working ?? todayISO()
}

export function useWorkingDate(): string {
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => working,
  )
  return getWorkingDate()
}

/** " on 3 Dec 2026" when the working date is not today. */
export function dateSuffix(iso: string): string {
  return iso === todayISO() ? '' : ` on ${formatDate(iso)}`
}
