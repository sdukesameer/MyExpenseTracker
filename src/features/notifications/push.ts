/* ---------------------------------------------------------------------------
   Phone notifications (Web Push), per device

   Works in Android Chrome and desktop browsers; on iPhone only on iOS 16.4+
   once the app is on the Home Screen and opened from there — Safari in a tab
   cannot receive push. The server side is netlify/functions/capture.mjs (a
   payment captured) and reminders.mjs (daily reminder, budget, recurring,
   weekly summary); both send to every subscription saved for the person.
   --------------------------------------------------------------------------- */

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { onBeforeSignOut } from '@/lib/auth'
import { fetchCaptureStatus, type CaptureStatus } from '@/features/capture/api'

export type PushState = 'on' | 'off' | 'denied' | 'ios-install' | 'unsupported' | 'unconfigured' | 'checking'

export const PUSH_STATE_TEXT: Record<PushState, string> = {
  checking: 'Checking…',
  on: 'On for this device',
  off: 'Off on this device',
  denied: 'Blocked — allow notifications for this site in your browser or phone settings',
  'ios-install': 'On iPhone, add the app to your Home Screen first (Share → Add to Home Screen) and open it from there',
  unsupported: 'This browser cannot receive notifications',
  unconfigured: 'Not set up on this site yet: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are missing in Netlify',
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export function isIOSBrowserTab() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  return ios && !standalone
}

function base64UrlBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

// getRegistration, not .ready: .ready never settles where no worker registered
// (the dev server), and the switch would hang.
async function registration() {
  if (!pushSupported()) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

async function subscription() {
  const reg = await registration()
  return reg ? reg.pushManager.getSubscription() : null
}

export async function pushState(status: CaptureStatus): Promise<PushState> {
  if (isIOSBrowserTab()) return 'ios-install'
  if (!pushSupported()) return 'unsupported'
  if (status.deployed && !status.push) return 'unconfigured'
  if (Notification.permission === 'denied') return 'denied'
  try {
    return (await subscription()) ? 'on' : 'off'
  } catch {
    return 'off'
  }
}

async function save(sub: PushSubscription) {
  const json = sub.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys?.p256dh,
    p_auth: json.keys?.auth,
    p_ua: navigator.userAgent.slice(0, 300),
  })
  if (error) throw new Error(/schema cache|could not find/i.test(error.message) ? 'Run supabase/capture.sql first — it adds the notification tables' : error.message)
}

/** Must run from a tap: iOS only shows the permission sheet for one. */
export async function enablePush() {
  const status = await fetchCaptureStatus()
  if (!status.pushKey) throw new Error(status.deployed ? 'Notifications are not set up on this site yet' : 'The notification service is not reachable here (it runs on Netlify)')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked — allow them in your settings' : 'Permission was not given')
  const reg = await registration()
  if (!reg) throw new Error('The app is still installing — try again in a moment')
  const wanted = base64UrlBytes(status.pushKey)
  let sub = await reg.pushManager.getSubscription()
  // A subscription made under a different server key cannot be reused; drop it first.
  const had = sub?.options?.applicationServerKey
  if (sub && had) {
    const bytes = new Uint8Array(had)
    if (bytes.length !== wanted.length || bytes.some((b, i) => b !== wanted[i])) {
      await sub.unsubscribe()
      sub = null
    }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted })
  await save(sub)
}

export async function disablePush() {
  const sub = await subscription()
  if (!sub) return
  await supabase.rpc('remove_push_subscription', { p_endpoint: sub.endpoint })
  await sub.unsubscribe()
}

/** On sign-in: this device's subscription belongs to whoever is signed in now. */
export async function syncPush() {
  try {
    const sub = await subscription()
    if (sub) await save(sub)
  } catch {
    /* the switch shows the truth when opened */
  }
}

/** A notification from this device, to prove it can show them. */
export async function testNotification() {
  if (!pushSupported()) throw new Error('This browser cannot show notifications')
  if (Notification.permission !== 'granted') {
    const p = await Notification.requestPermission()
    if (p !== 'granted') throw new Error('Permission was not given')
  }
  const reg = await registration()
  const options: NotificationOptions = { body: 'Notifications work on this device', icon: '/icons/android-chrome-192x192.png', badge: '/icons/favicon-32x32.png', tag: 'test' }
  if (reg) await reg.showNotification('Expenses', options)
  else new Notification('Expenses', options)
}

// Before signing out: this device stops getting the last person's notifications.
onBeforeSignOut(() => disablePush().catch(() => undefined))

export function usePushState() {
  const [state, setState] = useState<PushState>('checking')
  const [status, setStatus] = useState<CaptureStatus>({ deployed: false })
  const show = useCallback(async (s: CaptureStatus) => {
    setStatus(s)
    setState(await pushState(s))
  }, [])
  const refresh = useCallback(() => fetchCaptureStatus().then(show), [show])
  useEffect(() => {
    void fetchCaptureStatus().then(show)
  }, [show])
  return { state, status, refresh }
}
