import { useSyncExternalStore } from 'react'

/* An in-app confirm dialog, promise-based, instead of window.confirm (which
   blocks the page, looks foreign in an installed app, and cannot be styled). */

export interface ConfirmRequest {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}
interface Pending extends ConfirmRequest {
  resolve: (ok: boolean) => void
}

let current: Pending | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function confirmDialog(req: ConfirmRequest): Promise<boolean> {
  current?.resolve(false)
  return new Promise((resolve) => {
    current = { ...req, resolve }
    emit()
  })
}

export function settleConfirm(ok: boolean) {
  const c = current
  current = null
  emit()
  c?.resolve(ok)
}

export function useConfirmRequest() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}
