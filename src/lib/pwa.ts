/* ---------------------------------------------------------------------------
   Installing the app, and keeping it up to date

   - Registers /sw.js (production only — the dev server serves source modules
     that a cache would only get in the way of).
   - Holds Chrome/Edge's beforeinstallprompt so Settings → App and the banner
     can offer "Install"; on iOS, where there is no prompt, explains
     Share → Add to Home Screen instead.
   - When a new deploy's worker is waiting, offers "Reload" rather than
     swapping code out from under an open form.
   --------------------------------------------------------------------------- */

import { useSyncExternalStore } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface PwaState {
  canInstall: boolean
  installed: boolean
  updateReady: boolean
  isIOS: boolean
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

let deferred: BeforeInstallPromptEvent | null = null
let waiting: ServiceWorker | null = null
let state: PwaState = { canInstall: false, installed: isStandalone(), updateReady: false, isIOS }
const listeners = new Set<() => void>()
const set = (patch: Partial<PwaState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export function usePwa() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

export function initPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    set({ canInstall: true })
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    set({ canInstall: false, installed: true })
  })

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  let controlled = !!navigator.serviceWorker.controller
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const track = (w: ServiceWorker | null) => {
        if (!w) return
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) {
            waiting = w
            set({ updateReady: true })
          }
        })
      }
      if (reg.waiting && navigator.serviceWorker.controller) {
        waiting = reg.waiting
        set({ updateReady: true })
      }
      reg.addEventListener('updatefound', () => track(reg.installing))
      // An installed app can stay open for days: look for a deploy hourly.
      setInterval(() => reg.update().catch(() => undefined), 60 * 60 * 1000)
      let reloading = false
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        // The first worker taking over a first visit changes nothing on the page;
        // reloading would only throw away what is being typed.
        if (!controlled) {
          controlled = true
          return
        }
        if (reloading) return
        reloading = true
        window.location.reload()
      })
    } catch {
      /* not fatal: the app works without a worker, just not offline */
    }
  })
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  await deferred.prompt()
  const { outcome } = await deferred.userChoice
  deferred = null
  set({ canInstall: false })
  return outcome === 'accepted'
}

export function applyUpdate() {
  if (waiting) waiting.postMessage('skip-waiting')
  else window.location.reload()
}

/** The number on the app icon: payments waiting for a note. */
export function setAppBadge(count: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  try {
    if (count > 0) nav.setAppBadge?.(count)?.catch(() => undefined)
    else nav.clearAppBadge?.()?.catch(() => undefined)
  } catch {
    /* unsupported */
  }
}
