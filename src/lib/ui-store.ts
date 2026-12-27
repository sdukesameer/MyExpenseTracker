import { useSyncExternalStore } from 'react'
import type { Expense, NewExpense } from './types'

/* App-wide overlays that can be opened from anywhere: the FAB, a keyboard
   shortcut, a home-screen shortcut, a notification, a captured payment. */

export interface AddPrefill extends Partial<NewExpense> {
  /** Open straight into the receipt scanner. */
  scan?: boolean
  /** A captured bank payment this expense will settle (see features/capture). */
  captureId?: number
  /** Explain where the prefill came from. */
  source?: string
}

interface UiState {
  add: AddPrefill | null
  /** Counts openings of the Add sheet: a fresh form for each, even with the same prefill. */
  addSeq: number
  edit: Expense | null
  search: boolean
}

let state: UiState = { add: null, addSeq: 0, edit: null, search: false }
const listeners = new Set<() => void>()
const set = (patch: Partial<UiState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export const openAdd = (prefill: AddPrefill = {}) => set({ add: prefill, addSeq: state.addSeq + 1 })
export const closeAdd = () => set({ add: null })
export const openEdit = (e: Expense) => set({ edit: e })
export const closeEdit = () => set({ edit: null })
export const openSearch = () => set({ search: true })
export const closeSearch = () => set({ search: false })

export function useUi() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}
