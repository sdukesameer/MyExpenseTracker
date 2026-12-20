import { useSyncExternalStore } from 'react'

export type ToastKind = 'success' | 'error' | 'info' | 'warning'
export interface Toast {
  id: number
  message: string
  kind: ToastKind
  action?: { label: string; onClick: () => void }
  duration: number
}

let toasts: Toast[] = []
const listeners = new Set<() => void>()
let seq = 0
const emit = () => listeners.forEach((l) => l())

export function toast(message: string, kind: ToastKind = 'success', opts: { action?: Toast['action']; duration?: number } = {}) {
  const t: Toast = { id: ++seq, message, kind, action: opts.action, duration: opts.duration ?? (opts.action ? 6000 : kind === 'error' ? 5000 : 3000) }
  toasts = [...toasts.slice(-2), t]
  emit()
  setTimeout(() => dismissToast(t.id), t.duration)
  if (kind === 'success') haptic(10)
  if (kind === 'error') haptic([20, 40, 20])
  return t.id
}

export function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

export function useToasts() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => toasts,
  )
}

/** A short vibration on devices that have one. */
export function haptic(pattern: number | number[] = 8) {
  try {
    if ('vibrate' in navigator) navigator.vibrate(pattern)
  } catch {
    /* unsupported */
  }
}
