/* ---------------------------------------------------------------------------
   App lock — Face ID / fingerprint / Windows Hello before the app shows

   A ledger of what you spend, sitting unlocked on a home screen. WebAuthn
   asks the device's own platform authenticator (no password, nothing sent to
   a server). It is a convenience lock for this device: the data is not
   encrypted by it, and anyone signed in elsewhere is unaffected.

   There is always a way past it: signing out. Being locked out of your own
   records by a lost credential would be worse than the risk it guards.
   --------------------------------------------------------------------------- */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Fingerprint, LogOut } from 'lucide-react'
import { onBeforeSignOut, useAuth } from '@/lib/auth'
import { toast } from '@/lib/toast'
import { Button, Switch } from '@/components/ui'
import { SettingRow } from '@/components/Section'
import { Logo } from '@/components/Logo'

const KEY = 'et:lock:on'
const CRED = 'et:lock:cred'
const HIDDEN_AT = 'et:lock:hiddenAt'
/** Returning within this long after switching away does not ask again. */
const GRACE_MS = 60_000

const supported = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials && window.isSecureContext

const read = (k: string) => {
  try {
    return localStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
// The lock belongs to the account that set it up (KEY holds its user id) and to
// the credential made then. Missing either one means no lock, never "any
// passkey for this site unlocks it".
const lockOn = (uid?: string) => supported() && !!uid && read(KEY) === uid && !!read(CRED)

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = b64.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(s + '==='.slice((s.length + 3) % 4))
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
function bytesToB64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

async function platformAvailable(): Promise<boolean> {
  if (!supported()) return false
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

async function enroll(user: { id: string; email?: string; name: string }): Promise<boolean> {
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: random(32),
        rp: { name: 'Expenses' },
        user: { id: new TextEncoder().encode(user.id), name: user.email || 'you', displayName: user.name },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60_000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null
    if (!cred) return false
    localStorage.setItem(CRED, bytesToB64(cred.rawId))
    localStorage.setItem(KEY, user.id)
    return true
  } catch (err) {
    toast((err as Error).name === 'NotAllowedError' ? 'Cancelled' : 'This device could not set that up', 'error')
    return false
  }
}

function disable() {
  try {
    localStorage.removeItem(KEY)
    localStorage.removeItem(CRED)
    localStorage.removeItem(HIDDEN_AT)
  } catch {
    /* ignore */
  }
}

async function verify(): Promise<boolean> {
  const id = read(CRED)
  if (!id) return false
  try {
    const got = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        allowCredentials: [{ type: 'public-key', id: b64ToBytes(id) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    })
    return !!got
  } catch {
    return false
  }
}

export function LockGate({ children }: { children: ReactNode }) {
  const { signOut, user } = useAuth()
  const uid = user?.id
  const [locked, setLocked] = useState(() => lockOn(uid))

  // Any sign-out (not only the lock screen's) turns it off, so the next person
  // to sign in on this device never inherits someone else's lock.
  useEffect(() => {
    const off = onBeforeSignOut(disable)
    return () => {
      off()
    }
  }, [])
  const [busy, setBusy] = useState(false)
  const asked = useRef(false)

  const attempt = useCallback(async () => {
    setBusy(true)
    const ok = await verify()
    setBusy(false)
    if (ok) {
      asked.current = false
      setLocked(false)
    } else toast('Not recognised — try again', 'error')
  }, [])

  // Lock again when the app comes back after more than a minute away.
  useEffect(() => {
    const onVis = () => {
      if (!lockOn(uid)) return
      if (document.visibilityState === 'hidden') {
        try {
          localStorage.setItem(HIDDEN_AT, String(Date.now()))
        } catch {
          /* ignore */
        }
      } else if (Date.now() - Number(read(HIDDEN_AT) || Date.now()) > GRACE_MS) {
        setLocked(true)
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [uid])

  // Ask straight away when the lock appears; iOS shows the sheet without another tap.
  useEffect(() => {
    if (locked && !asked.current && document.visibilityState === 'visible') {
      asked.current = true
      void attempt()
    }
  }, [locked, attempt])

  if (!locked) return <>{children}</>
  return (
    <div className="aurora grid min-h-dvh place-items-center px-6">
      <div className="flex w-full max-w-xs animate-pop flex-col items-center text-center">
        <Logo className="size-16" />
        <h1 className="mt-5 font-display text-2xl font-semibold">Expenses is locked</h1>
        <p className="mt-1 text-sm text-white/70">Unlock with Face ID, your fingerprint or your device PIN.</p>
        <Button size="lg" className="mt-8 w-full" loading={busy} icon={<Fingerprint className="size-5" />} onClick={attempt}>
          Unlock
        </Button>
        <button
          type="button"
          className="mt-4 inline-flex items-center gap-1.5 text-sm text-white/70 hover:text-white"
          onClick={async () => {
            // The escape hatch: without it a lost credential would lock you out for good.
            disable()
            await signOut()
            setLocked(false)
          }}
        >
          <LogOut className="size-4" /> Sign out instead
        </button>
      </div>
    </div>
  )
}

/** Settings → App & security. Hidden where the device has no biometric/PIN authenticator. */
export function LockSettings() {
  const { user, displayName } = useAuth()
  const [available, setAvailable] = useState(false)
  const [on, setOn] = useState(() => lockOn(user?.id))
  useEffect(() => {
    void platformAvailable().then(setAvailable)
  }, [])
  if (!available || !user) return null
  const change = async (next: boolean) => {
    if (next) {
      if (await enroll({ id: user.id, email: user.email, name: displayName })) {
        setOn(true)
        toast('App lock is on for this device', 'success')
      }
    } else {
      disable()
      setOn(false)
      toast('App lock turned off', 'success')
    }
  }
  return (
    <SettingRow
      title="Lock with Face ID / fingerprint"
      description="Asks when the app opens, or comes back after a minute away. A convenience lock on this device only — it does not encrypt your data, and notifications still show on your lock screen. Signing out turns it off."
    >
      <Switch checked={on} onChange={change} label="App lock" />
    </SettingRow>
  )
}
